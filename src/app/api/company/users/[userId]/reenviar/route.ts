import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { inviteEmailStatus, sendInviteEmail, type InviteRole } from '@/lib/company-invite-email';
import { rewriteAuthActionLink } from '@/lib/auth-action-link';

/**
 * Reenvía la invitación de un miembro pendiente: regenera los enlaces de
 * verificación y de creación de clave (los guardados pueden estar vencidos),
 * los actualiza en la membresía y envía el correo con Resend. Solo dueño o
 * administrador de esa empresa.
 */

const clean = (value: unknown) => String(value ?? '').trim();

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

async function buildInviteLinks(email: string, origin: string) {
  const actionCodeSettings = {
    url: `${origin}/auth/action`,
    handleCodeInApp: false,
  };
  const [verificationLink, passwordResetLink] = await Promise.all([
    adminAuth.generateEmailVerificationLink(email, actionCodeSettings),
    adminAuth.generatePasswordResetLink(email, actionCodeSettings),
  ]);
  // El Admin SDK apunta al handler por defecto de Firebase con una API key
  // incrustada que puede estar expirada; el handler propio /auth/action usa
  // la clave vigente de la app. Ver src/lib/auth-action-link.ts.
  return {
    verificationLink: rewriteAuthActionLink(verificationLink, origin),
    passwordResetLink: rewriteAuthActionLink(passwordResetLink, origin),
  };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const uid = await requireUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { companyId } = await request.json();
    const { userId } = await params;
    if (!companyId) {
      return NextResponse.json({ error: 'companyId es requerido.' }, { status: 400 });
    }

    const requesterMembership = await getMembership(companyId, uid);
    if (!requesterMembership || !['owner', 'admin'].includes(String(requesterMembership.role))) {
      return NextResponse.json(
        { error: 'No tienes permisos para reenviar invitaciones de esta empresa.' },
        { status: 403 }
      );
    }

    const memberRef = adminDb.collection('companies').doc(companyId).collection('users').doc(userId);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Miembro no encontrado.' }, { status: 404 });
    }
    const memberData = memberSnap.data() ?? {};

    let authUser = null;
    try {
      authUser = await adminAuth.getUser(userId);
    } catch {
      authUser = null;
    }
    if (authUser?.emailVerified) {
      return NextResponse.json(
        { error: 'Esa persona ya verificó su correo: no necesita otra invitación.' },
        { status: 409 }
      );
    }

    const email = clean(authUser?.email || memberData.email).toLowerCase();
    if (!email) {
      return NextResponse.json(
        { error: 'Ese miembro no tiene correo registrado para reenviarle la invitación.' },
        { status: 422 }
      );
    }

    const role = (['owner', 'admin', 'accountant', 'auxiliar_contable', 'vendedor'].includes(
      String(memberData.role)
    )
      ? memberData.role
      : 'accountant') as InviteRole;
    const links = await buildInviteLinks(email, request.nextUrl.origin);

    await memberRef.set(
      {
        status: 'pending',
        email,
        inviteExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        // M-02: los enlaces regenerados no se guardan en la membresía.
        inviteResentAt: FieldValue.serverTimestamp(),
        inviteResentBy: uid,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    const companySnap = await adminDb.collection('companies').doc(companyId).get();
    const result = await sendInviteEmail(email, {
      companyName: clean(companySnap.data()?.name) || 'tu empresa',
      role,
      verificationLink: links.verificationLink,
      passwordResetLink: links.passwordResetLink,
    });
    const emailStatus = inviteEmailStatus(result);

    await memberRef.set(
      {
        inviteEmailStatus: emailStatus.status,
        inviteEmailAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EDITAR',
      module: 'Usuarios y Roles',
      description: `Reenvió la invitación a ${email} (correo: ${emailStatus.status}).`,
    });

    return NextResponse.json({
      success: true,
      message: `Invitación regenerada para ${email}. ${emailStatus.message}`,
      email: emailStatus,
      invitationLink: links.passwordResetLink,
      verificationLink: links.verificationLink,
      passwordResetLink: links.passwordResetLink,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error reenviando invitación:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo reenviar la invitación.') },
      { status: 500 }
    );
  }
}
