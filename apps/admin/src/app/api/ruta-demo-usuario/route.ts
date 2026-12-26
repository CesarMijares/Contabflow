import { randomInt } from 'node:crypto';
import { NextResponse } from 'next/server';
import admin from 'firebase-admin';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { writeAudit } from '@/lib/audit';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { DEMO_NOMBRE, confirmacionDemoValida, esEmpresaDemo } from '@/lib/ruta-demo';
import {
  DEMO_USUARIO_EMAIL, DEMO_USUARIO_NOMBRE, DEMO_USUARIO_ROL,
  evaluarUsuarioDemo, generarContrasenaDemo, membresiaDemoUnica,
} from '@/lib/ruta-demo-usuario';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Usuario demo limitado para la reunión de enero 2027.
 *
 * Solo superadmin (ruta:view), confirmando el nombre exacto de la demo.
 * Crea o restablece demo-restaurante@iatalenthub.com con correo verificado
 * y membresía ÚNICA en «Restaurante — DEMO» como accountant (mínimo
 * privilegio de la API Ruta; sin MFA obligatorio y sin rol interno, así
 * que no entra a admin.iatalenthub.com ni ve otra empresa).
 *
 * La contraseña se genera en servidor y viaja una sola vez en esta
 * respuesta (no-store): nunca se guarda en claro, ni en auditoría, ni en
 * logs. Restablecer genera otra, invalida la anterior y revoca sesiones
 * y refresh tokens. Si el correo ya existiera con accesos fuera de la
 * demo, se detiene con 409 sin tocar nada.
 *
 * Requiere que la empresa demo ya exista (sembrar primero): crear el
 * usuario sin empresa dejaría una cuenta suelta, así que se exige el
 * orden sembrar → crear usuario.
 */

const sinCache = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401, headers: sinCache });
  if (!can(actor.role, 'ruta:view')) {
    await writeAudit({
      request, action: 'access_denied', result: 'denied', uid: actor.uid,
      email: actor.email, role: actor.role, reason: 'ruta:view usuario demo',
    }).catch(() => undefined);
    return NextResponse.json(
      { error: 'El usuario demo es solo para el superadmin.' }, { status: 403, headers: sinCache });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (!confirmacionDemoValida(body.confirmacion)) {
    await writeAudit({
      request, action: 'ruta_demo_usuario', result: 'denied', uid: actor.uid, email: actor.email,
      role: actor.role, reason: 'Confirmación inválida usuario demo',
    }).catch(() => undefined);
    return NextResponse.json({
      error: `Escribe el nombre exacto «${DEMO_NOMBRE}» para confirmar.`,
    }, { status: 400, headers: sinCache });
  }

  const db = adminDb();
  try {
    // La empresa demo debe existir y ser del superadmin (doble llave).
    const snap = await db.collection('companies').where('name', '==', DEMO_NOMBRE).limit(5).get();
    const demo = snap.docs.find((d) => d.data()?.ownerId === actor.uid && esEmpresaDemo(d.data()?.name));
    if (!demo) {
      await writeAudit({
        request, action: 'ruta_demo_usuario', result: 'denied', uid: actor.uid, email: actor.email,
        role: actor.role, reason: 'Usuario demo sin empresa demo sembrada',
      }).catch(() => undefined);
      return NextResponse.json({
        error: `Primero siembra la demo: la empresa «${DEMO_NOMBRE}» todavía no existe. Pulsa «Sembrar demo restaurante» y luego crea el usuario demo.`,
      }, { status: 409, headers: sinCache });
    }
    const companyId = demo.id;

    let authUser: admin.auth.UserRecord | null = null;
    try {
      authUser = await adminAuth().getUserByEmail(DEMO_USUARIO_EMAIL);
    } catch (e: any) {
      if (e?.code !== 'auth/user-not-found') throw e;
    }

    let perfil: Record<string, any> = {};
    let tieneMembresiaDemo = false;
    let esInterno = false;
    if (authUser) {
      const [perfilSnap, membresiaSnap, internoSnap] = await Promise.all([
        db.collection('users').doc(authUser.uid).get(),
        db.collection('companies').doc(companyId).collection('users').doc(authUser.uid).get(),
        db.collection('internal_users').doc(authUser.uid).get(),
      ]);
      perfil = (perfilSnap.data() ?? {}) as Record<string, any>;
      tieneMembresiaDemo = membresiaSnap.exists;
      esInterno = internoSnap.exists && internoSnap.data()?.active !== false;
    }

    const veredicto = evaluarUsuarioDemo({
      existeEnAuth: Boolean(authUser),
      companyIds: Array.isArray(perfil.companyIds) ? perfil.companyIds.map(String) : [],
      activeCompanyId: perfil.activeCompanyId ? String(perfil.activeCompanyId) : null,
      tieneMembresiaDemo,
      marcadoDemo: perfil.demoUsuario === true,
      esInterno,
      demoCompanyId: companyId,
    });
    if (!veredicto.ok) {
      await writeAudit({
        request, action: 'ruta_demo_usuario', result: 'denied', uid: actor.uid, email: actor.email,
        role: actor.role, target: companyId, reason: `Conflicto usuario demo: ${veredicto.motivo}`,
      }).catch(() => undefined);
      return NextResponse.json({ error: veredicto.motivo }, { status: 409, headers: sinCache });
    }

    const contrasena = generarContrasenaDemo((max) => randomInt(max));
    let uid: string;
    if (authUser) {
      uid = authUser.uid;
      await adminAuth().updateUser(uid, {
        password: contrasena, emailVerified: true, disabled: false,
        displayName: DEMO_USUARIO_NOMBRE,
      });
    } else {
      const creado = await adminAuth().createUser({
        email: DEMO_USUARIO_EMAIL, password: contrasena, emailVerified: true,
        disabled: false, displayName: DEMO_USUARIO_NOMBRE,
      });
      uid = creado.uid;
    }
    // La contraseña anterior deja de servir y ninguna sesión vieja sobrevive.
    await adminAuth().revokeRefreshTokens(uid).catch(() => undefined);

    const ts = admin.firestore.FieldValue.serverTimestamp();
    const unica = membresiaDemoUnica(companyId);
    const batch = db.batch();
    batch.set(db.collection('companies').doc(companyId).collection('users').doc(uid), {
      role: unica.role, status: 'verified', email: DEMO_USUARIO_EMAIL,
      demoUsuario: true, joinedAt: ts, updatedAt: ts, updatedBy: actor.uid,
      invitationLink: admin.firestore.FieldValue.delete(),
      verificationLink: admin.firestore.FieldValue.delete(),
      passwordResetLink: admin.firestore.FieldValue.delete(),
    }, { merge: true });
    batch.set(db.collection('users').doc(uid), {
      id: uid, email: DEMO_USUARIO_EMAIL, name: DEMO_USUARIO_NOMBRE,
      companyIds: unica.companyIds, activeCompanyId: unica.activeCompanyId,
      status: 'active', demoUsuario: true,
      isAdmin: false, isSuperAdmin: false, adminPanelAccess: false,
      updatedAt: ts,
    }, { merge: true });
    // Sin documento MFA: un accountant no lo requiere y en la reunión no
    // debe aparecer ninguna pantalla de código de dos pasos.
    batch.delete(db.collection('users').doc(uid).collection('private').doc('mfa'));
    await batch.commit();

    const sesiones = await db.collection('users').doc(uid).collection('sessions').limit(100).get();
    if (!sesiones.empty) {
      const lote = db.batch();
      for (const s of sesiones.docs) {
        if (!['closed', 'revoked', 'expired'].includes(String(s.data()?.status || 'active'))) {
          lote.update(s.ref, {
            status: 'revoked', revokedAt: ts, revokedReason: 'usuario_demo_restablecido',
          });
        }
      }
      await lote.commit();
    }

    await writeAudit({
      request, action: 'ruta_demo_usuario', result: 'success', uid: actor.uid, email: actor.email,
      role: actor.role, target: companyId,
      reason: `Usuario demo ${veredicto.accion === 'crear' ? 'creado' : 'restablecido'}: `
        + `${DEMO_USUARIO_EMAIL} rol ${DEMO_USUARIO_ROL} solo en «${DEMO_NOMBRE}» (uid ${uid}). `
        + 'Contraseña mostrada una vez al superadmin, no registrada.',
    }).catch(() => undefined);

    return NextResponse.json({
      ok: true, accion: veredicto.accion, email: DEMO_USUARIO_EMAIL, role: DEMO_USUARIO_ROL,
      companyId, companyName: DEMO_NOMBRE,
      // Única vez que la contraseña sale del servidor: esta respuesta.
      contrasena,
      detalle: veredicto.accion === 'crear'
        ? 'Usuario demo creado con correo verificado y membresía única en la demo.'
        : 'Contraseña restablecida: la anterior ya no sirve y las sesiones viejas quedaron revocadas.',
    }, { headers: sinCache });
  } catch (e: any) {
    await writeAudit({
      request, action: 'ruta_demo_usuario', result: 'error', uid: actor.uid, email: actor.email,
      role: actor.role,
      reason: `Usuario demo restaurante: ${String(e?.message || e).slice(0, 300)}`,
    }).catch(() => undefined);
    return NextResponse.json(
      { error: e?.message || 'No se pudo crear el usuario demo.' },
      { status: e?.status || 500, headers: sinCache });
  }
}
