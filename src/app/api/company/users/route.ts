import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';

type CompanyRole = 'owner' | 'admin' | 'accountant';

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
  if (normalized === 'owner' || normalized === 'admin' || normalized === 'accountant') {
    return normalized;
  }
  return null;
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

    const [companySnap, membershipsSnap] = await Promise.all([
      adminDb.collection('companies').doc(companyId).get(),
      adminDb.collection('companies').doc(companyId).collection('users').get(),
    ]);

    const members = await Promise.all(
      membershipsSnap.docs.map(async (memberDoc) => {
        const memberData = memberDoc.data();
        const userSnap = await adminDb.collection('users').doc(memberDoc.id).get();
        const userData = userSnap.data() ?? {};

        return {
          id: memberDoc.id,
          name: userData.name || userData.email || 'Usuario',
          email: userData.email || '',
          avatar: userData.photoURL || '',
          role: memberData.role || 'accountant',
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
      members,
    });
  } catch (error: any) {
    console.error('Error listando miembros:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudo listar los miembros.' },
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
    if (!companyId || !email || !role) {
      return NextResponse.json({ error: 'Faltan campos requeridos.' }, { status: 400 });
    }

    const membership = await getMembership(companyId, uid);
    if (!membership || !['owner', 'admin'].includes(String(membership.role))) {
      return NextResponse.json({ error: 'No tienes permisos para invitar usuarios.' }, { status: 403 });
    }

    const normalizedRole = normalizeRole(String(role));
    if (!normalizedRole || normalizedRole === 'owner') {
      return NextResponse.json({ error: 'Rol inválido para invitación.' }, { status: 400 });
    }

    const userQuerySnap = await adminDb
      .collection('users')
      .where('email', '==', String(email).trim().toLowerCase())
      .limit(1)
      .get();

    if (userQuerySnap.empty) {
      return NextResponse.json(
        { error: 'El usuario no existe en Firestore. Debe registrarse primero.' },
        { status: 404 }
      );
    }

    const targetUserDoc = userQuerySnap.docs[0];
    const targetUserId = targetUserDoc.id;
    const targetUserData = targetUserDoc.data() ?? {};
    const companyUserRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('users')
      .doc(targetUserId);

    const existingMembership = await companyUserRef.get();
    if (existingMembership.exists) {
      return NextResponse.json({ error: 'El usuario ya pertenece a esta empresa.' }, { status: 409 });
    }

    await adminDb.runTransaction(async (transaction) => {
      transaction.set(companyUserRef, {
        role: normalizedRole,
        joinedAt: FieldValue.serverTimestamp(),
      });

      const nextCompanyIds = Array.isArray(targetUserData.companyIds)
        ? targetUserData.companyIds
        : [];

      transaction.update(targetUserDoc.ref, {
        companyIds: nextCompanyIds.includes(companyId)
          ? nextCompanyIds
          : FieldValue.arrayUnion(companyId),
        activeCompanyId: targetUserData.activeCompanyId || companyId,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CREAR',
      module: 'Usuarios y Roles',
      description: `Agregó a ${targetUserData.email || email} con rol ${normalizedRole}.`,
    });

    return NextResponse.json({ success: true, message: 'Usuario agregado a la empresa.' });
  } catch (error: any) {
    console.error('Error invitando usuario:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudo invitar al usuario.' },
      { status: 500 }
    );
  }
}
