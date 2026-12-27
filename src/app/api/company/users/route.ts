import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { assertSeatAvailable, getCompanySeats } from '@/lib/plan-limits';
import { randomBytes } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { inviteEmailStatus, sendInviteEmail } from '@/lib/company-invite-email';
import { rewriteAuthActionLink } from '@/lib/auth-action-link';
import { sendMemberAddedEmail } from '@/lib/member-notice-email';

type CompanyRole = 'owner' | 'admin' | 'accountant' | 'auxiliar_contable' | 'vendedor';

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

async function getAuthUserByEmail(email: string) {
  try {
    return await adminAuth.getUserByEmail(email);
  } catch (error: any) {
    if (error?.code === 'auth/user-not-found') return null;
    throw error;
  }
}

async function getAuthUserById(uid: string) {
  try {
    return await adminAuth.getUser(uid);
  } catch {
    return null;
  }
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

export async function GET(request: NextRequest) {
  try {
    const uid = await requireUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');
    if (!companyId) {
      return NextResponse.json({ error: 'companyId es requerido' }, { status: 400 });
    }

    const membership = await getMembership(companyId, uid);
    if (!membership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, membershipsSnap] = await Promise.all([
      companyRef.get(),
      companyRef.collection('users').get(),
    ]);

    const seats = await getCompanySeats(companyId);
    const members = await Promise.all(
      membershipsSnap.docs.map(async (memberDoc) => {
        const memberData = memberDoc.data();
        const [userSnap, authUser] = await Promise.all([
          adminDb.collection('users').doc(memberDoc.id).get(),
          getAuthUserById(memberDoc.id),
        ]);
        const userData = userSnap.data() ?? {};
        const emailVerified = Boolean(authUser?.emailVerified);
        const storedStatus = clean(memberData.status) || (emailVerified ? 'verified' : 'pending');
        const status = emailVerified ? (storedStatus === 'active' ? 'active' : 'verified') : storedStatus;

        if (emailVerified && storedStatus !== 'verified' && storedStatus !== 'active') {
          await memberDoc.ref.set(
            {
              status: 'verified',
              verifiedAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }

        return {
          id: memberDoc.id,
          name: userData.name || authUser?.displayName || userData.email || authUser?.email || 'Usuario',
          email: userData.email || authUser?.email || memberData.email || '',
          avatar: userData.photoURL || authUser?.photoURL || '',
          role: memberData.role || 'accountant',
          status,
          emailVerified,
          invitedAt: memberData.invitedAt?.toDate?.()?.toISOString?.() || null,
          verifiedAt: memberData.verifiedAt?.toDate?.()?.toISOString?.() || null,
          // M-02: los enlaces de invitación ya no se guardan ni se devuelven
          // al listar; solo viajan en la respuesta de invitar/reenviar.
          invitationLink: null,
          verificationLink: null,
          passwordResetLink: null,
          joinedAt: memberData.joinedAt?.toDate?.()?.toISOString?.() || null,
        };
      })
    );

    return NextResponse.json({
      company: {
        id: companyId,
        name: companySnap.data()?.name || 'Empresa',
      },
      currentUserRole: membership.role || 'accountant',
      seats,
      members,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error listando miembros:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo listar los miembros.') },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const uid = await requireUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { companyId, email, role } = await request.json();
    const normalizedEmail = clean(email).toLowerCase();
    if (!companyId || !normalizedEmail || !role) {
      return NextResponse.json({ error: 'Faltan campos requeridos.' }, { status: 400 });
    }

    const membership = await getMembership(companyId, uid);
    if (!membership || !['owner', 'admin'].includes(String(membership.role))) {
      return NextResponse.json({ error: 'No tienes permisos para invitar usuarios.' }, { status: 403 });
    }

    const normalizedRole = normalizeRole(String(role));
    if (normalizedRole === 'admin' && membership.role !== 'owner') {
      return NextResponse.json(
        { error: 'Solo el dueño puede invitar administradores.' },
        { status: 403 }
      );
    }
    if (!normalizedRole || normalizedRole === 'owner') {
      return NextResponse.json({ error: 'Rol inválido para invitación.' }, { status: 400 });
    }

    // Cupo de usuarios del plan (el ya-miembro se rechaza más abajo con 409).
    await assertSeatAvailable(companyId);

    let authUser = await getAuthUserByEmail(normalizedEmail);
    if (!authUser) {
      authUser = await adminAuth.createUser({
        email: normalizedEmail,
        emailVerified: false,
        password: randomBytes(24).toString('base64url'),
        disabled: false,
      });
    }

    const targetUserId = authUser.uid;
    const companyUserRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('users')
      .doc(targetUserId);

    const existingMembership = await companyUserRef.get();
    if (existingMembership.exists) {
      return NextResponse.json({ error: 'El usuario ya pertenece a esta empresa.' }, { status: 409 });
    }

    const userRef = adminDb.collection('users').doc(targetUserId);
    const userSnap = await userRef.get();
    const targetUserData = userSnap.data() ?? {};
    const links = await buildInviteLinks(normalizedEmail, request.nextUrl.origin);

    await adminDb.runTransaction(async (transaction) => {
      transaction.set(companyUserRef, {
        role: normalizedRole,
        // M-06: quien ya tenía cuenta queda invitado hasta aceptar (7 días,
        // sin ocupar cupo ni dar acceso); quien no, pendiente de verificar.
        status: authUser.emailVerified ? 'invitado' : 'pending',
        inviteExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        email: normalizedEmail,
        // M-02: sin enlaces guardados en la membresía; quien los tenga
        // podría fijar la clave del invitado.
        invitedAt: FieldValue.serverTimestamp(),
        invitedBy: uid,
        joinedAt: FieldValue.serverTimestamp(),
      });

      const nextCompanyIds = Array.isArray(targetUserData.companyIds)
        ? targetUserData.companyIds
        : [];

      transaction.set(
        userRef,
        {
          id: targetUserId,
          email: normalizedEmail,
          name: targetUserData.name || authUser.displayName || normalizedEmail,
          companyIds: nextCompanyIds.includes(companyId)
            ? nextCompanyIds
            : FieldValue.arrayUnion(companyId),
          activeCompanyId: targetUserData.activeCompanyId || companyId,
          status: targetUserData.status || 'active',
          createdAt: targetUserData.createdAt || FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CREAR',
      module: 'Usuarios y Roles',
      description: `Agregó a ${normalizedEmail} con rol ${normalizedRole}.`,
    });

    // Firebase solo genera los enlaces; el correo lo enviamos nosotros con Resend.
    // Un fallo de correo no deshace la invitación: se reporta el estado tal cual
    // para que la UI avise y ofrezca copiar los enlaces.
    let emailStatus: ReturnType<typeof inviteEmailStatus>;
    if (authUser.emailVerified) {
      // M-07: ya tenía cuenta verificada; se le avisa que fue agregada.
      const companySnap = await adminDb.collection('companies').doc(companyId).get();
      const aviso = await sendMemberAddedEmail(normalizedEmail, {
        empresa: clean(companySnap.data()?.name) || 'tu empresa',
        role: normalizedRole,
      }).catch(() => null);
      emailStatus = {
        status: aviso?.status === 'sent' ? 'sent' : 'skipped',
        message:
          aviso?.status === 'sent'
            ? 'La persona ya tenía cuenta verificada y le avisamos por correo que fue agregada.'
            : 'La persona ya tenía el correo verificado: quedó agregada.',
      };
    } else {
      const companySnap = await adminDb.collection('companies').doc(companyId).get();
      const result = await sendInviteEmail(normalizedEmail, {
        companyName: clean(companySnap.data()?.name) || 'tu empresa',
        role: normalizedRole,
        verificationLink: links.verificationLink,
        passwordResetLink: links.passwordResetLink,
      });
      emailStatus = inviteEmailStatus(result);
      await companyUserRef.set(
        {
          inviteEmailStatus: emailStatus.status,
          inviteEmailAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    return NextResponse.json({
      success: true,
      message: authUser.emailVerified
        ? 'Usuario agregado a la empresa.'
        : `Invitación creada. ${emailStatus.message}`,
      email: emailStatus,
      invitationLink: links.passwordResetLink,
      verificationLink: links.verificationLink,
      passwordResetLink: links.passwordResetLink,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error invitando usuario:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo invitar al usuario.') },
      { status: 500 }
    );
  }
}
