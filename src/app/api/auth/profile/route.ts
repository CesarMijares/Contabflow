import { NextRequest, NextResponse } from 'next/server';
import { clientIp, enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, rawAdminAuth } from '@/lib/firebase-admin';
import { LEGAL_DOCUMENTS } from '@/lib/legal';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  return rawAdminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
}

async function buildProfile(uid: string) {
  const userSnap = await adminDb.collection('users').doc(uid).get();

  if (!userSnap.exists) {
    return null;
  }

  const userData = userSnap.data() ?? {};
  const companyIds = Array.isArray(userData.companyIds) ? userData.companyIds.map(clean).filter(Boolean) : [];
  const activeCompanyId = clean(userData.activeCompanyId) || null;

  let membershipRole = clean(userData.role) || null;
  let companyData: FirebaseFirestore.DocumentData | null = null;

  if (activeCompanyId) {
    const [membershipSnap, companySnap] = await Promise.all([
      adminDb.collection('companies').doc(activeCompanyId).collection('users').doc(uid).get(),
      adminDb.collection('companies').doc(activeCompanyId).get(),
    ]);

    if (membershipSnap.exists) {
      membershipRole = clean(membershipSnap.data()?.role) || membershipRole;
    }

    if (companySnap.exists) {
      companyData = companySnap.data() ?? {};
    }
  }

  return {
    id: clean(userData.id) || uid,
    email: clean(userData.email),
    name: clean(userData.name),
    companyIds,
    activeCompanyId,
    role: membershipRole,
    plan: clean(companyData?.plan) || clean(userData.plan) || 'trial',
    subscriptionStatus: clean(companyData?.subscriptionStatus) || clean(userData.subscriptionStatus) || null,
    planActivatedAt: serializeTimestamp(companyData?.planActivatedAt ?? userData.planActivatedAt),
    planExpiresAt: serializeTimestamp(companyData?.planExpiresAt ?? userData.planExpiresAt),
    status: clean(userData.status) || 'active',
    adminPanelAccess: userData.adminPanelAccess === true,
    isAdmin: userData.isAdmin === true,
    isSuperAdmin: userData.isSuperAdmin === true,
    wizard: userData.wizard && typeof userData.wizard === 'object' ? userData.wizard : undefined,
    legalAcceptedVersion: clean(userData.legalAcceptedVersion) || null,
    privacyAcceptedVersion: clean(userData.privacyAcceptedVersion) || null,
    legalAcceptedAt: serializeTimestamp(userData.legalAcceptedAt),
  };
}

export async function GET(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const profile = await buildProfile(decoded.uid);

    if (!profile) {
      return NextResponse.json({ error: 'Perfil no encontrado.' }, { status: 404 });
    }

    return NextResponse.json({ profile });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const status = error.message === 'No autorizado.' ? 401 : 500;
    return NextResponse.json(
      { error: error.message || 'No se pudo cargar el perfil.' },
      { status }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const body = await request.json();
    const action = clean(body.action);
    const userRef = adminDb.collection('users').doc(decoded.uid);

    if (action === 'create') {
      const name = clean(body.name) || clean(decoded.name) || 'Usuario';
      const email = clean(body.email) || clean(decoded.email);
      const existingSnap = await userRef.get();

      if (!existingSnap.exists) {
        await userRef.set({
          id: decoded.uid,
          email,
          name,
          companyIds: [],
          activeCompanyId: null,
          role: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          status: 'active',
        });
      }

      const profile = await buildProfile(decoded.uid);
      return NextResponse.json({ success: true, profile });
    }

    if (action === 'mark-login') {
      await enforceRateLimit('login', decoded.uid);
      await enforceRateLimit('loginIp', clientIp(request));
      const profile = await buildProfile(decoded.uid);

      if (!profile) {
        return NextResponse.json(
          { error: 'Tu cuenta no tiene un perfil autorizado en el sistema.' },
          { status: 403 }
        );
      }

      if (profile.status !== 'active') {
        return NextResponse.json({ error: 'Tu usuario no esta activo.' }, { status: 403 });
      }

      if (body.requireActiveCompany === true) {
        if (!profile.activeCompanyId || !profile.companyIds.includes(profile.activeCompanyId)) {
          return NextResponse.json(
            { error: 'Tu usuario no esta asociado a una empresa activa. No tienes acceso al sistema.' },
            { status: 403 }
          );
        }

        const membershipSnap = await adminDb
          .collection('companies')
          .doc(profile.activeCompanyId)
          .collection('users')
          .doc(decoded.uid)
          .get();

        if (!membershipSnap.exists) {
          return NextResponse.json(
            { error: 'Tu usuario no tiene membresia valida en la empresa activa.' },
            { status: 403 }
          );
        }
      }

      await userRef.set(
        {
          updatedAt: FieldValue.serverTimestamp(),
          lastLoginAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const refreshedProfile = await buildProfile(decoded.uid);
      return NextResponse.json({ success: true, profile: refreshedProfile });
    }

    if (action === 'accept-legal') {
      const termsVersion = clean(body.termsVersion);
      const privacyVersion = clean(body.privacyVersion);

      if (
        termsVersion !== LEGAL_DOCUMENTS.termsVersion ||
        privacyVersion !== LEGAL_DOCUMENTS.privacyVersion
      ) {
        return NextResponse.json(
          { error: 'La version legal enviada no coincide con la version vigente.' },
          { status: 400 }
        );
      }

      await userRef.set(
        {
          legalAcceptedVersion: termsVersion,
          privacyAcceptedVersion: privacyVersion,
          legalAcceptedAt: FieldValue.serverTimestamp(),
          legalAcceptedBy: decoded.uid,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const refreshedProfile = await buildProfile(decoded.uid);
      return NextResponse.json({ success: true, profile: refreshedProfile });
    }

    return NextResponse.json({ error: 'Accion no valida.' }, { status: 400 });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const status = error.message === 'No autorizado.' ? 401 : 500;
    return NextResponse.json(
      { error: error.message || 'No se pudo actualizar el perfil.' },
      { status }
    );
  }
}
