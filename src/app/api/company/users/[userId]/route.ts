import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { sendMemberRemovedEmail, sendRoleChangedEmail } from '@/lib/member-notice-email';
import { revokeSessions } from '@/lib/session-revocation';

async function companyName(companyId: string) {
  const snap = await adminDb.collection('companies').doc(companyId).get();
  return String(snap.data()?.name || 'tu empresa');
}

type CompanyRole = 'owner' | 'admin' | 'accountant' | 'auxiliar_contable' | 'vendedor';

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.split('Bearer ')[1];
  const decodedToken = await adminAuth.verifyIdToken(token);
  return decodedToken.uid;
}

async function getMembership(companyId: string, uid: string) {
  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  return membershipSnap.exists ? membershipSnap.data() : null;
}

function normalizeRole(role: string): CompanyRole | null {
  const normalized = role.trim().toLowerCase();
  if (normalized === 'contador') return 'accountant';
  if (normalized === 'auxiliar') return 'auxiliar_contable';
  if (
    normalized === 'owner' ||
    normalized === 'admin' ||
    normalized === 'accountant' ||
    normalized === 'auxiliar_contable' ||
    normalized === 'vendedor'
  ) {
    return normalized;
  }
  return null;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const uid = await requireUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { companyId, role } = await request.json();
    const { userId } = await params;

    if (!companyId || !role) {
      return NextResponse.json({ error: 'Faltan campos requeridos.' }, { status: 400 });
    }

    const requesterMembership = await getMembership(companyId, uid);
    if (!requesterMembership || !['owner', 'admin'].includes(String(requesterMembership.role))) {
      return NextResponse.json({ error: 'No tienes permisos para cambiar roles.' }, { status: 403 });
    }

    const normalizedRole = normalizeRole(String(role));
    // Nadie se asciende a dueño por esta ruta (antes un admin podía hacerse owner a sí mismo
    // o a otro miembro) y nadie cambia su propio rol.
    if (normalizedRole === 'owner') {
      return NextResponse.json(
        { error: 'La propiedad de la empresa no se asigna desde aquí. Escribe a soporte para transferirla.' },
        { status: 403 }
      );
    }
    if (userId === uid) {
      return NextResponse.json({ error: 'No puedes cambiar tu propio rol.' }, { status: 403 });
    }
    if (!normalizedRole) {
      return NextResponse.json({ error: 'Rol inválido.' }, { status: 400 });
    }

    const memberRef = adminDb.collection('companies').doc(companyId).collection('users').doc(userId);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Miembro no encontrado.' }, { status: 404 });
    }

    if (memberSnap.data()?.role === 'owner') {
      return NextResponse.json({ error: 'No se puede cambiar el rol del propietario.' }, { status: 409 });
    }
    if (
      (memberSnap.data()?.role === 'admin' || normalizedRole === 'admin') &&
      requesterMembership.role !== 'owner'
    ) {
      return NextResponse.json(
        { error: 'Solo el dueño gestiona administradores.' },
        { status: 403 }
      );
    }

    const roleAnterior = String(memberSnap.data()?.role || '');
    await memberRef.update({
      role: normalizedRole,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const userSnap = await adminDb.collection('users').doc(userId).get();
    const targetEmail = userSnap.data()?.email || userId;

    // M-16: avisar al afectado de su nuevo rol.
    if (userSnap.data()?.email && roleAnterior !== normalizedRole) {
      await sendRoleChangedEmail(String(userSnap.data()?.email), {
        empresa: await companyName(companyId),
        roleAnterior,
        roleNuevo: normalizedRole,
      }).catch((error) => console.error('No se pudo avisar el cambio de rol:', error));
    }

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EDITAR',
      module: 'Usuarios y Roles',
      description: `Actualizó el rol de ${targetEmail} a ${normalizedRole}.`,
    });

    return NextResponse.json({ success: true, message: 'Rol actualizado.' });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error actualizando rol:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar el rol.') },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const uid = await requireUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');
    const { userId } = await params;

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es requerido.' }, { status: 400 });
    }

    const requesterMembership = await getMembership(companyId, uid);
    if (!requesterMembership || !['owner', 'admin'].includes(String(requesterMembership.role))) {
      return NextResponse.json({ error: 'No tienes permisos para eliminar miembros.' }, { status: 403 });
    }

    const memberRef = adminDb.collection('companies').doc(companyId).collection('users').doc(userId);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Miembro no encontrado.' }, { status: 404 });
    }

    if (memberSnap.data()?.role === 'owner') {
      return NextResponse.json({ error: 'No se puede eliminar al propietario.' }, { status: 409 });
    }
    if (memberSnap.data()?.role === 'admin' && requesterMembership.role !== 'owner') {
      return NextResponse.json({ error: 'Solo el dueño gestiona administradores.' }, { status: 403 });
    }

    const userRef = adminDb.collection('users').doc(userId);
    const userSnap = await userRef.get();
    const userData = userSnap.data() ?? {};
    const companyIds = Array.isArray(userData.companyIds) ? userData.companyIds.filter((id: string) => id !== companyId) : [];

    await adminDb.runTransaction(async (transaction) => {
      transaction.delete(memberRef);
      transaction.update(userRef, {
        companyIds,
        activeCompanyId:
          userData.activeCompanyId === companyId ? companyIds[0] ?? null : userData.activeCompanyId ?? null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'ELIMINAR',
      module: 'Usuarios y Roles',
      description: `Eliminó de la empresa a ${userData.email || userId}.`,
    });

    // M-16: cerrar sus sesiones y avisarle por correo.
    await revokeSessions({
      db: adminDb,
      auth: adminAuth,
      scope: { tipo: 'usuario', uid: userId },
      aplicar: true,
      motivo: 'miembro_eliminado_de_empresa',
    }).catch((error) => console.error('No se pudieron revocar sesiones del miembro eliminado:', error));
    if (userData.email) {
      await sendMemberRemovedEmail(String(userData.email), {
        empresa: await companyName(companyId),
      }).catch((error) => console.error('No se pudo avisar la eliminación del miembro:', error));
    }

    return NextResponse.json({ success: true, message: 'Miembro eliminado de la empresa.' });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error eliminando miembro:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar el miembro.') },
      { status: 500 }
    );
  }
}
