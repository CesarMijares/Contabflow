import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { writeAudit } from '@/lib/audit';
import { adminDb } from '@/lib/firebase-admin';
import { confirmacionValida, ejecutarPruebaRuta } from '@/lib/ruta-probador';
import { conApiRutaDelActor } from '@/lib/ruta-actor-api';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const hoyEcuador = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const ROLES_RUTA = ['owner', 'admin', 'accountant', 'contador'];

/**
 * Probador de aceptación de la API de ruta. Solo superadmin (ruta:view) y
 * solo sobre empresas cuyo nombre dice PRUEBA, confirmando el nombre exacto.
 * Se autentica como el propio superadmin (ver ruta-actor-api) y queda en
 * internal_audit_logs.
 */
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
  try {
    const { pasos, sesion } = await conApiRutaDelActor(actor.uid, async (fetchApi, sesion) => ({
      sesion,
      pasos: await ejecutarPruebaRuta({
        companyId, fecha, fetchApi, uuid: randomUUID,
        efectivoContado: () => efectivoContadoHoy(companyId, actor.uid, fecha),
      }),
    }));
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
  }
}
