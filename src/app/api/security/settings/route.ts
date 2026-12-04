import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

const DEFAULT_ALERTS = {
  notifyNewLogin: true,
  notifyDifferentLocation: true,
  notifySessionRevoked: true,
};

const DEFAULT_POLICY = {
  inactivityHours: 72,
  maxActiveSessions: 5,
  blockSimultaneousSessions: false,
  mfaRequired: false,
};

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  return adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
}

function normalizeAlerts(value: any) {
  return {
    notifyNewLogin: typeof value?.notifyNewLogin === 'boolean' ? value.notifyNewLogin : DEFAULT_ALERTS.notifyNewLogin,
    notifyDifferentLocation:
      typeof value?.notifyDifferentLocation === 'boolean'
        ? value.notifyDifferentLocation
        : DEFAULT_ALERTS.notifyDifferentLocation,
    notifySessionRevoked:
      typeof value?.notifySessionRevoked === 'boolean'
        ? value.notifySessionRevoked
        : DEFAULT_ALERTS.notifySessionRevoked,
  };
}

function normalizePolicy(value: any) {
  const inactivityHours = Number(value?.inactivityHours ?? DEFAULT_POLICY.inactivityHours);
  const maxActiveSessions = Number(value?.maxActiveSessions ?? DEFAULT_POLICY.maxActiveSessions);

  return {
    inactivityHours: [24, 72, 168].includes(inactivityHours) ? inactivityHours : DEFAULT_POLICY.inactivityHours,
    maxActiveSessions:
      Number.isInteger(maxActiveSessions) && maxActiveSessions >= 1 && maxActiveSessions <= 10
        ? maxActiveSessions
        : DEFAULT_POLICY.maxActiveSessions,
    blockSimultaneousSessions:
      typeof value?.blockSimultaneousSessions === 'boolean'
        ? value.blockSimultaneousSessions
        : DEFAULT_POLICY.blockSimultaneousSessions,
    mfaRequired: typeof value?.mfaRequired === 'boolean' ? value.mfaRequired : DEFAULT_POLICY.mfaRequired,
  };
}

export async function GET(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    const userSnap = await adminDb.collection('users').doc(decoded.uid).get();
    const userData = userSnap.data() ?? {};
    const activeCompanyId = companyId || clean(userData.activeCompanyId);

    if (!activeCompanyId) {
      return NextResponse.json({
        alerts: normalizeAlerts(userData.securityAlerts),
        policy: DEFAULT_POLICY,
        canManagePolicy: false,
      });
    }

    const membershipSnap = await adminDb
      .collection('companies')
      .doc(activeCompanyId)
      .collection('users')
      .doc(decoded.uid)
      .get();

    if (!membershipSnap.exists) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa.' }, { status: 403 });
    }

    const policySnap = await adminDb
      .collection('companies')
      .doc(activeCompanyId)
      .collection('config')
      .doc('security')
      .get();
    const role = clean(membershipSnap.data()?.role);

    return NextResponse.json({
      alerts: normalizeAlerts(userData.securityAlerts),
      policy: normalizePolicy(policySnap.data()),
      canManagePolicy: ['owner', 'admin'].includes(role),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar configuracion de seguridad.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const action = clean(body.action);

    if (action === 'alerts') {
      const alerts = normalizeAlerts(body.alerts);
      await adminDb.collection('users').doc(decoded.uid).set(
        {
          securityAlerts: alerts,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return NextResponse.json({ success: true, alerts });
    }

    if (action === 'policy') {
      if (!companyId) {
        return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
      }
      await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin'], 'Tu rol no permite cambiar politicas de seguridad.');
      const policy = normalizePolicy(body.policy);
      await adminDb.collection('companies').doc(companyId).collection('config').doc('security').set(
        {
          ...policy,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: decoded.uid,
        },
        { merge: true }
      );
      return NextResponse.json({ success: true, policy });
    }

    return NextResponse.json({ error: 'Accion no valida.' }, { status: 400 });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar configuracion de seguridad.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}
