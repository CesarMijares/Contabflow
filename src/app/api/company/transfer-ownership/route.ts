import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { sendRoleChangedEmail } from '@/lib/member-notice-email';

/**
 * M-17: transferir la propiedad de la empresa. Solo el dueño actual, a un
 * miembro ya aceptado y verificado. El dueño anterior queda como
 * administrador; ambos reciben aviso y queda en auditoría.
 */
export async function POST(request: NextRequest) {
  try {
    const header = request.headers.get('Authorization');
    if (!header?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }
    const decoded = await adminAuth.verifyIdToken(header.split('Bearer ')[1]);
    const uid = decoded.uid;
    const { companyId, newOwnerId } = await request.json();
    if (!companyId || !newOwnerId || newOwnerId === uid) {
      return NextResponse.json({ error: 'Faltan campos requeridos.' }, { status: 400 });
    }
    const usersRef = adminDb.collection('companies').doc(companyId).collection('users');
    const [currentSnap, targetSnap, companySnap] = await Promise.all([
      usersRef.doc(uid).get(),
      usersRef.doc(newOwnerId).get(),
      adminDb.collection('companies').doc(companyId).get(),
    ]);
    if (currentSnap.data()?.role !== 'owner') {
      return NextResponse.json(
        { error: 'Solo el dueño puede transferir la propiedad.' },
        { status: 403 }
      );
    }
    const target = targetSnap.data();
    if (!targetSnap.exists || ['invitado', 'pending', 'inactive', 'disabled', 'removed'].includes(String(target?.status))) {
      return NextResponse.json(
        { error: 'La persona debe ser miembro aceptado y verificado de la empresa.' },
        { status: 422 }
      );
    }
    const empresa = String(companySnap.data()?.name || 'tu empresa');
    const roleAnterior = String(target?.role || 'accountant');

    await adminDb.runTransaction(async (transaction) => {
      transaction.set(
        usersRef.doc(newOwnerId),
        { role: 'owner', updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
      transaction.set(
        usersRef.doc(uid),
        { role: 'admin', updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
      transaction.set(
        adminDb.collection('companies').doc(companyId),
        { ownerId: newOwnerId, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EDITAR',
      module: 'Usuarios y Roles',
      description: `Transfirió la propiedad de la empresa a ${target?.email || newOwnerId}.`,
    });

    const [newOwnerProfile, oldOwnerProfile] = await Promise.all([
      adminDb.collection('users').doc(newOwnerId).get(),
      adminDb.collection('users').doc(uid).get(),
    ]);
    if (newOwnerProfile.data()?.email) {
      await sendRoleChangedEmail(String(newOwnerProfile.data()?.email), {
        empresa,
        roleAnterior,
        roleNuevo: 'owner',
      }).catch(() => undefined);
    }
    if (oldOwnerProfile.data()?.email) {
      await sendRoleChangedEmail(String(oldOwnerProfile.data()?.email), {
        empresa,
        roleAnterior: 'owner',
        roleNuevo: 'admin',
      }).catch(() => undefined);
    }

    return NextResponse.json({
      success: true,
      message: 'Propiedad transferida. Quedaste como administrador.',
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo transferir la propiedad.') },
      { status: 500 }
    );
  }
}
