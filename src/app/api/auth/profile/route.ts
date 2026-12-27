import { NextRequest, NextResponse } from 'next/server';
import { clientIp, enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, rawAdminAuth } from '@/lib/firebase-admin';
import { LEGAL_DOCUMENTS } from '@/lib/legal';
import { ensureUserProfile, evaluateLoginAccess } from '@/lib/login-gate';
import { isMfaPendingForSession } from '@/lib/mfa-guard';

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
      { error: safeErrorMessage(error, 'No se pudo cargar el perfil.') },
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
      // Política: con Google solo entra quien ya está registrado o invitado. El registro es con
      // correo y contraseña; después puede entrar también con Google (misma cuenta).
      if (decoded.firebase?.sign_in_provider === 'google.com' && !(await userRef.get()).exists) {
        await evaluateLoginAccess(decoded); // borra la cuenta vacía y lanza NOT_REGISTERED
      }
      const name = clean(body.name) || clean(decoded.name) || 'Usuario';
      const email = clean(body.email) || clean(decoded.email);
      await ensureUserProfile({ uid: decoded.uid, email, name });

      // M-04: aceptación de Términos/Privacidad marcada en el registro.
      // Solo se guarda si la versión enviada es la vigente; si no coincide,
      // la pantalla legal dentro de la app la pedirá de nuevo.
      const termsVersion = clean(body.termsVersion);
      const privacyVersion = clean(body.privacyVersion);
      if (
        termsVersion === LEGAL_DOCUMENTS.termsVersion &&
        privacyVersion === LEGAL_DOCUMENTS.privacyVersion
      ) {
        await userRef.set(
          {
            legalAcceptedVersion: termsVersion,
            privacyAcceptedVersion: privacyVersion,
            legalAcceptedAt: FieldValue.serverTimestamp(),
            legalAcceptedBy: decoded.uid,
            legalAcceptedSource: 'registro',
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      const profile = await buildProfile(decoded.uid);
      return NextResponse.json({ success: true, profile });
    }

    if (action === 'mark-login') {
      await enforceRateLimit('login', decoded.uid);
      await enforceRateLimit('loginIp', clientIp(request));
      // Correo verificado, registrado, activo, con empresa válida y plan vigente (o renovación).
      const access = await evaluateLoginAccess(decoded);

      await userRef.set(
        {
          updatedAt: FieldValue.serverTimestamp(),
          lastLoginAt: FieldValue.serverTimestamp(),
          ...(decoded.picture ? { photoURL: String(decoded.picture) } : {}),
        },
        { merge: true }
      );

      const refreshedProfile = await buildProfile(decoded.uid);
      // M-10: el login sabe de una vez si debe pasar el dos pasos, sin
      // esperar a que la primera API protegida lo rechace.
      const mfaPending = await isMfaPendingForSession(
        decoded,
        request.headers.get('x-contabflow-session-id'),
        request.headers.get('x-contabflow-device-id')
      ).catch(() => false);
      return NextResponse.json({
        success: true,
        profile: refreshedProfile,
        access: { ...access, mfaPending },
      });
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
      { error: safeErrorMessage(error, 'No se pudo actualizar el perfil.') },
      { status }
    );
  }
}
