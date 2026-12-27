import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { assertSeatAvailable } from '@/lib/plan-limits';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';

/**
 * M-06: invitaciones por aceptar. Quien ya tenía cuenta verificada queda
 * como «invitado» (sin acceso ni cupo) hasta aceptar o rechazar aquí.
 * La invitación vence a los 7 días.
 */

async function requireUid(request: NextRequest) {
  const header = request.headers.get('Authorization');
  if (!header?.startsWith('Bearer ')) return null;
  const decoded = await adminAuth.verifyIdToken(header.split('Bearer ')[1]);
  return decoded.uid;
}

function toMillis(value: any) {
  if (!value) return 0;
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

export async function GET(request: NextRequest) {
  try {
    const uid = await requireUid(request);
    if (!uid) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    const profile = (await adminDb.collection('users').doc(uid).get()).data() ?? {};
    const companyIds: string[] = Array.isArray(profile.companyIds) ? profile.companyIds : [];
    const invitaciones = [];
    for (const companyId of companyIds) {
      const [memberSnap, companySnap] = await Promise.all([
        adminDb.collection('companies').doc(companyId).collection('users').doc(uid).get(),
        adminDb.collection('companies').doc(companyId).get(),
      ]);
      const member = memberSnap.data();
      if (!memberSnap.exists || member?.status !== 'invitado') continue;
      invitaciones.push({
        companyId,
        empresa: String(companySnap.data()?.name || 'Empresa'),
        role: String(member.role || 'accountant'),
        venceAt: toMillis(member.inviteExpiresAt)
          ? new Date(toMillis(member.inviteExpiresAt)).toISOString()
          : null,
        vencida: toMillis(member.inviteExpiresAt) > 0 && toMillis(member.inviteExpiresAt) < Date.now(),
      });
    }
    return NextResponse.json({ invitaciones });
  } catch (error: any) {
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las invitaciones.') },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const uid = await requireUid(request);
    if (!uid) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    const { companyId, action } = await request.json();
    if (!companyId || !['accept', 'reject'].includes(action)) {
      return NextResponse.json({ error: 'Faltan campos requeridos.' }, { status: 400 });
    }
    const memberRef = adminDb.collection('companies').doc(companyId).collection('users').doc(uid);
    const memberSnap = await memberRef.get();
    const member = memberSnap.data();
    if (!memberSnap.exists || member?.status !== 'invitado') {
      return NextResponse.json({ error: 'No tienes una invitación pendiente en esa empresa.' }, { status: 404 });
    }
    const vence = toMillis(member.inviteExpiresAt);
    if (vence > 0 && vence < Date.now()) {
      return NextResponse.json(
        { error: 'La invitación venció. Pide que te la reenvíen.' },
        { status: 410 }
      );
    }

    if (action === 'reject') {
      await adminDb.runTransaction(async (transaction) => {
        transaction.delete(memberRef);
        transaction.set(
          adminDb.collection('users').doc(uid),
          { companyIds: FieldValue.arrayRemove(companyId), updatedAt: FieldValue.serverTimestamp() },
          { merge: true }
        );
      });
      await createAuditRecordAdmin({
        companyId,
        uid,
        action: 'EDITAR',
        module: 'Usuarios y Roles',
        description: 'Rechazó la invitación a la empresa.',
      });
      return NextResponse.json({ success: true, message: 'Invitación rechazada.' });
    }

    // El cupo se ocupa al aceptar, no al invitar.
    await assertSeatAvailable(companyId);
    await memberRef.set(
      {
        status: 'verified',
        acceptedAt: FieldValue.serverTimestamp(),
        inviteExpiresAt: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EDITAR',
      module: 'Usuarios y Roles',
      description: 'Aceptó la invitación a la empresa.',
    });
    return NextResponse.json({ success: true, message: 'Invitación aceptada. Ya puedes entrar.' });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo procesar la invitación.') },
      { status: error?.status || 500 }
    );
  }
}
