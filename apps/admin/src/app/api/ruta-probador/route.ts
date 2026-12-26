import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { writeAudit } from '@/lib/audit';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  confirmacionValida, ejecutarPruebaRuta, type FetchApi,
} from '@/lib/ruta-probador';
import {
  cabecerasProbador, documentoRevocacionProbador, documentoSesionEfimera,
  elegirSesionReutilizable,
} from '@/lib/ruta-probador-sesion';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const hoyEcuador = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const ROLES_RUTA = ['owner', 'admin', 'accountant', 'contador'];

/**
 * Probador de aceptación de la API de ruta. Solo superadmin (ruta:view) y
 * solo sobre empresas cuyo nombre dice PRUEBA, confirmando el nombre exacto.
 *
 * Se autentica como el propio usuario interno que pulsa el botón: custom
 * token Firebase para su uid (Admin SDK) canjeado por ID token en Identity
 * Toolkit con la API key pública ya configurada. El token nunca se devuelve
 * ni se registra. No es impersonación de terceros: es el superadmin
 * ejecutando la prueba que él mismo ordenó, y queda en internal_audit_logs.
 */
async function idTokenDelActor(uid: string): Promise<string> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) throw new Error('Falta NEXT_PUBLIC_FIREBASE_API_KEY en el servidor del admin.');
  const customToken = await adminAuth().createCustomToken(uid);
  const r = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.idToken) {
    throw new Error(`No se pudo canjear el token de sesión (Identity Toolkit HTTP ${r.status}).`);
  }
  return String(data.idToken);
}

/**
 * Sesión activa registrada que la API principal exige además del Bearer
 * (x-contabflow-session-id → users/{uid}/sessions/{id} activa y con MFA
 * verificado). Reutiliza la del login normal del propio superadmin si sirve;
 * si no, crea una efímera marcada del probador —la sesión interna del admin
 * ya exigió su segundo factor— que el llamador revoca al terminar.
 */
async function sesionParaProbador(uid: string): Promise<{ sessionId: string; efimera: boolean }> {
  const sesionesRef = adminDb().collection('users').doc(uid).collection('sessions');
  const snap = await sesionesRef.get();
  const reutilizable = elegirSesionReutilizable(
    snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })),
    Date.now(),
  );
  if (reutilizable) return { sessionId: reutilizable, efimera: false };
  const sessionId = `ruta-probador-${randomUUID()}`;
  await sesionesRef.doc(sessionId).set(documentoSesionEfimera(uid, new Date()));
  return { sessionId, efimera: true };
}

/** Efectivo en caja hoy según las operaciones registradas del actor. */
async function efectivoContadoHoy(companyId: string, uid: string, fecha: string): Promise<number> {
  const snap = await adminDb().collection('companies').doc(companyId)
    .collection('ruta_operaciones')
    .where('fecha', '==', fecha).where('uid', '==', uid).get();
  let cents = 0;
  for (const doc of snap.docs) {
    const o = doc.data();
    if (o.estado === 'error') continue;
    const metodo = String(o.detalle?.metodo ?? '');
    if (metodo !== 'efectivo') continue;
    if (o.tipo === 'venta') cents += Math.round((Number(o.resultado?.pagado) || 0) * 100);
    else if (o.tipo === 'abono') cents += Math.round((Number(o.resultado?.monto ?? o.monto) || 0) * 100);
    else if (o.tipo === 'gasto') cents -= Math.round((Number(o.monto) || 0) * 100);
  }
  return cents / 100;
}

export async function POST(request: Request) {
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'ruta:view')) {
    await writeAudit({
      request, action: 'access_denied', result: 'denied', uid: actor.uid,
      email: actor.email, role: actor.role, reason: 'ruta:view probador',
    }).catch(() => undefined);
    return NextResponse.json(
      { error: 'El probador de la API de ruta es solo para el superadmin.' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const companyId = String(body.companyId ?? '').trim();
  const confirmacion = String(body.confirmacion ?? '');
  if (!companyId) return NextResponse.json({ error: 'Selecciona la empresa de prueba.' }, { status: 400 });

  const companySnap = await adminDb().collection('companies').doc(companyId).get().catch(() => null);
  if (!companySnap?.exists) {
    return NextResponse.json({ error: 'La empresa seleccionada no existe.' }, { status: 404 });
  }
  const companyName = String(companySnap.data()?.name ?? '').trim();
  if (!confirmacionValida(companyName, confirmacion)) {
    await writeAudit({
      request, action: 'ruta_probador', result: 'denied', uid: actor.uid, email: actor.email,
      role: actor.role, target: companyId,
      reason: `Confirmación inválida o empresa sin PRUEBA: ${companyName}`,
    }).catch(() => undefined);
    return NextResponse.json({
      error: 'Solo se prueba sobre empresas cuyo nombre dice PRUEBA, escribiendo el nombre exacto para confirmar.',
    }, { status: 400 });
  }
  const memberSnap = await adminDb().collection('companies').doc(companyId)
    .collection('users').doc(actor.uid).get().catch(() => null);
  const memberRole = String(memberSnap?.data()?.role ?? '').trim().toLowerCase();
  if (!memberSnap?.exists || !ROLES_RUTA.includes(memberRole)) {
    return NextResponse.json({
      error: 'Tu usuario no es miembro con rol de ruta en esa empresa; la API lo rechazaría.',
    }, { status: 403 });
  }

  const fecha = hoyEcuador();
  let sesion: { sessionId: string; efimera: boolean } | null = null;
  try {
    const idToken = await idTokenDelActor(actor.uid);
    sesion = await sesionParaProbador(actor.uid);
    const base = String(process.env.APP_URL || 'https://contabflow.vercel.app').replace(/\/$/, '');
    const fetchApi: FetchApi = async (method, path, payload) => {
      const r = await fetch(`${base}${path}`, {
        method,
        headers: cabecerasProbador(idToken, sesion!.sessionId, Boolean(payload)),
        body: payload ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(60_000),
      });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    };
    const pasos = await ejecutarPruebaRuta({
      companyId, fecha, fetchApi, uuid: randomUUID,
      efectivoContado: () => efectivoContadoHoy(companyId, actor.uid, fecha),
    });
    const ok = pasos.every((p) => p.ok);
    await writeAudit({
      request, action: 'ruta_probador', result: ok ? 'success' : 'error',
      uid: actor.uid, email: actor.email, role: actor.role, target: companyId,
      reason: `Prueba aceptación Fase 1 en «${companyName}» (${fecha}), `
        + `sesión ${sesion.efimera ? 'efímera del probador (revocada al terminar)' : 'reutilizada del login'}: `
        + pasos.map((p) => `${p.id}=${p.ok ? 'PASS' : 'FAIL'}`).join(' '),
    }).catch(() => undefined);
    return NextResponse.json({ ok, companyName, fecha, pasos });
  } catch (e: any) {
    await writeAudit({
      request, action: 'ruta_probador', result: 'error', uid: actor.uid, email: actor.email,
      role: actor.role, target: companyId,
      reason: `Prueba aceptación Fase 1 en «${companyName}»: ${String(e?.message || e).slice(0, 300)}`,
    }).catch(() => undefined);
    return NextResponse.json(
      { error: e?.message || 'No se pudo ejecutar la prueba de aceptación.' },
      { status: e?.status || 500 });
  } finally {
    // La sesión efímera no sobrevive a la prueba, salga bien o mal.
    if (sesion?.efimera) {
      await adminDb().collection('users').doc(actor.uid).collection('sessions')
        .doc(sesion.sessionId)
        .set(documentoRevocacionProbador(new Date()), { merge: true })
        .catch(() => undefined);
    }
  }
}
