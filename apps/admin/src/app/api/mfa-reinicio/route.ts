import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { writeAudit } from '@/lib/audit';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { documentoRevocacionSesion, validarReinicioMfa } from '@/lib/mfa-reset';

export const dynamic = 'force-dynamic';

/**
 * Reinicio acotado de la verificación en dos pasos de UN usuario.
 *
 * Solo superadmin (permiso mfa:reset, que ningún otro rol tiene), con
 * motivo obligatorio y confirmación escribiendo el correo exacto. Borra
 * solo users/{uid}/private/mfa y revoca las sesiones registradas de esa
 * cuenta; no toca a otros usuarios, empresas ni certificados. Al
 * siguiente ingreso ContabFlow exige re-enrolar antes de servir datos
 * (MFA_ENROLL_REQUIRED), así que no queda ventana sin segundo factor.
 * Todo intento —éxito, denegado o error— queda en internal_audit_logs.
 */
export async function POST(request: Request) {
  let actor = null;
  try {
    assertSameOrigin(request);
    actor = await getCurrentActor();
  } catch {
    actor = null;
  }
  if (!actor) {
    return NextResponse.json({ error: 'Sesión interna obligatoria.' }, { status: 401 });
  }
  if (!can(actor.role, 'mfa:reset')) {
    await writeAudit({
      request, action: 'mfa_reset', result: 'denied',
      uid: actor.uid, email: actor.email, role: actor.role, reason: 'mfa:reset',
    }).catch(() => undefined);
    return NextResponse.json({ error: 'Solo el superadmin puede reiniciar la verificación en dos pasos.' }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const validacion = validarReinicioMfa(body);
  if (!validacion.ok) {
    await writeAudit({
      request, action: 'mfa_reset', result: 'denied',
      uid: actor.uid, email: actor.email, role: actor.role, reason: validacion.error,
    }).catch(() => undefined);
    return NextResponse.json({ error: validacion.error }, { status: 400 });
  }
  const { email, motivo } = validacion.value;

  try {
    const user = await adminAuth().getUserByEmail(email);
    const db = adminDb();
    const userRef = db.collection('users').doc(user.uid);
    const [mfaSnap, sesionesSnap] = await Promise.all([
      userRef.collection('private').doc('mfa').get(),
      userRef.collection('sessions').get(),
    ]);
    const teniaMfa = mfaSnap.exists && mfaSnap.data()?.enabled === true;
    const activas = sesionesSnap.docs.filter(
      (d) => String(d.data()?.status || 'active') === 'active',
    );

    const batch = db.batch();
    batch.delete(userRef.collection('private').doc('mfa'));
    const revocacion = documentoRevocacionSesion(new Date());
    for (const sesion of activas) batch.set(sesion.ref, revocacion, { merge: true });
    await batch.commit();

    await writeAudit({
      request, action: 'mfa_reset', result: 'success',
      uid: actor.uid, email: actor.email, role: actor.role,
      reason: motivo, target: `${email} (${user.uid}) sesiones=${activas.length} mfaActivo=${teniaMfa}`,
    });

    return NextResponse.json({
      ok: true,
      email,
      teniaMfa,
      sesionesRevocadas: activas.length,
      mensaje: teniaMfa
        ? 'Verificación en dos pasos reiniciada. Al entrar a ContabFlow se le pedirá activar de nuevo con un QR nuevo y recibirá códigos de recuperación nuevos.'
        : 'La cuenta no tenía verificación en dos pasos activa; no había secreto que borrar. Sus sesiones quedaron revocadas y al entrar se le pedirá activarla si su rol la exige.',
    });
  } catch (error: any) {
    const noExiste = String(error?.code || '') === 'auth/user-not-found';
    await writeAudit({
      request, action: 'mfa_reset', result: 'error',
      uid: actor.uid, email: actor.email, role: actor.role,
      reason: motivo, target: email,
    }).catch(() => undefined);
    return NextResponse.json(
      { error: noExiste ? 'No existe una cuenta con ese correo.' : 'No se pudo reiniciar la verificación en dos pasos.' },
      { status: noExiste ? 404 : 500 },
    );
  }
}
