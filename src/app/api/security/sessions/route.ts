import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCache } from '@/lib/session-guard';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, rawAdminAuth } from '@/lib/firebase-admin';
import { sendSessionsRevokedEmail } from '@/lib/member-notice-email';

const DEFAULT_SECURITY_ALERTS = {
  notifyNewLogin: true,
  notifyDifferentLocation: true,
  notifySessionRevoked: true,
};

const DEFAULT_SESSION_POLICY = {
  inactivityHours: 72,
  maxActiveSessions: 5,
  blockSimultaneousSessions: false,
};

/**
 * M-12: sin política propia de la empresa, dueño y administrador parten de
 * una política más estricta (24 h de inactividad, 3 sesiones) que el resto
 * del equipo (72 h, 5 sesiones). La empresa puede ajustarla en Seguridad.
 */
function defaultPolicyForRole(role: string) {
  const normalized = String(role || '').trim().toLowerCase();
  if (normalized === 'owner' || normalized === 'admin') {
    return { inactivityHours: 24, maxActiveSessions: 3, blockSimultaneousSessions: false };
  }
  return DEFAULT_SESSION_POLICY;
}

const clean = (value: unknown) => String(value ?? '').trim();

function serializeDate(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

function toMillis(value: any) {
  if (!value) return 0;
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
  }
  return 0;
}

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  return rawAdminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
}

function getClientIp(request: NextRequest) {
  const forwarded = clean(request.headers.get('x-forwarded-for')).split(',')[0]?.trim();
  return (
    forwarded ||
    clean(request.headers.get('x-real-ip')) ||
    clean(request.headers.get('cf-connecting-ip')) ||
    clean(request.headers.get('x-vercel-forwarded-for')) ||
    null
  );
}

function parseDevice(userAgent: string) {
  const agent = userAgent.toLowerCase();
  const type = /ipad|tablet/.test(agent)
    ? 'tablet'
    : /mobile|android|iphone|ipod/.test(agent)
      ? 'mobile'
      : 'desktop';
  const os = /windows/.test(agent)
    ? 'Windows'
    : /mac os|macintosh/.test(agent)
      ? 'macOS'
      : /android/.test(agent)
        ? 'Android'
        : /iphone|ipad|ipod/.test(agent)
          ? 'iOS'
          : /linux/.test(agent)
            ? 'Linux'
            : 'Desconocido';
  const browser = /edg\//.test(agent)
    ? 'Edge'
    : /chrome|crios/.test(agent)
      ? 'Chrome'
      : /firefox|fxios/.test(agent)
        ? 'Firefox'
        : /safari/.test(agent)
          ? 'Safari'
          : 'Desconocido';

  return { type, os, browser, userAgent };
}

function getHeaderLocation(request: NextRequest) {
  const latitude = Number(clean(request.headers.get('x-vercel-ip-latitude')));
  const longitude = Number(clean(request.headers.get('x-vercel-ip-longitude')));

  return {
    source: 'network',
    country: clean(request.headers.get('x-vercel-ip-country')) || null,
    region: clean(request.headers.get('x-vercel-ip-country-region')) || null,
    city: clean(request.headers.get('x-vercel-ip-city')) || null,
    latitude: Number.isFinite(latitude) ? latitude : null,
    longitude: Number.isFinite(longitude) ? longitude : null,
  };
}

function normalizePreciseLocation(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  const latitude = Number(data.latitude);
  const longitude = Number(data.longitude);
  const accuracyMeters = Number(data.accuracyMeters);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;

  return {
    source: 'browser-geolocation',
    label: clean(data.label) || null,
    latitude,
    longitude,
    accuracyMeters: Number.isFinite(accuracyMeters) ? accuracyMeters : null,
    isPreciseWithinFiveMeters: Number.isFinite(accuracyMeters) && accuracyMeters <= 5,
    capturedAt: clean(data.capturedAt) || new Date().toISOString(),
  };
}

function buildSessionPayload(request: NextRequest, body: Record<string, unknown>) {
  const userAgent = clean(request.headers.get('user-agent')) || 'unknown';
  const preciseLocation = normalizePreciseLocation(body.location);
  const displayLocation =
    clean(body.locationLabel) ||
    clean((body.location as Record<string, unknown> | undefined)?.label) ||
    clean(preciseLocation?.label) ||
    null;

  return {
    device: parseDevice(userAgent),
    network: {
      ip: getClientIp(request),
      ...getHeaderLocation(request),
    },
    displayLocation,
    preciseLocation,
    lastSeenAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

async function logSecurityEvent(uid: string, payload: Record<string, unknown>) {
  await adminDb.collection('users').doc(uid).collection('security_events').add({
    uid,
    createdAt: FieldValue.serverTimestamp(),
    ...payload,
  });
}

async function createLoginNotification(uid: string, payload: { title: string; description: string }) {
  const userSnap = await adminDb.collection('users').doc(uid).get();
  const activeCompanyId = clean(userSnap.data()?.activeCompanyId);
  if (!activeCompanyId) return;

  const membershipSnap = await adminDb
    .collection('companies')
    .doc(activeCompanyId)
    .collection('users')
    .doc(uid)
    .get();
  if (!membershipSnap.exists) return;

  await adminDb.collection('companies').doc(activeCompanyId).collection('notifications').add({
    title: payload.title,
    description: payload.description,
    href: '/settings',
    severity: 'warning',
    isActive: true,
    readBy: [],
    createdAt: FieldValue.serverTimestamp(),
  });
}

function normalizeAlerts(value: any) {
  return {
    notifyNewLogin: typeof value?.notifyNewLogin === 'boolean' ? value.notifyNewLogin : DEFAULT_SECURITY_ALERTS.notifyNewLogin,
    notifyDifferentLocation:
      typeof value?.notifyDifferentLocation === 'boolean'
        ? value.notifyDifferentLocation
        : DEFAULT_SECURITY_ALERTS.notifyDifferentLocation,
    notifySessionRevoked:
      typeof value?.notifySessionRevoked === 'boolean'
        ? value.notifySessionRevoked
        : DEFAULT_SECURITY_ALERTS.notifySessionRevoked,
  };
}

function normalizePolicy(value: any) {
  const inactivityHours = Number(value?.inactivityHours ?? DEFAULT_SESSION_POLICY.inactivityHours);
  const maxActiveSessions = Number(value?.maxActiveSessions ?? DEFAULT_SESSION_POLICY.maxActiveSessions);
  return {
    inactivityHours: [24, 72, 168].includes(inactivityHours) ? inactivityHours : DEFAULT_SESSION_POLICY.inactivityHours,
    maxActiveSessions:
      Number.isInteger(maxActiveSessions) && maxActiveSessions >= 1 && maxActiveSessions <= 10
        ? maxActiveSessions
        : DEFAULT_SESSION_POLICY.maxActiveSessions,
    blockSimultaneousSessions:
      typeof value?.blockSimultaneousSessions === 'boolean'
        ? value.blockSimultaneousSessions
        : DEFAULT_SESSION_POLICY.blockSimultaneousSessions,
  };
}

async function getSecurityContext(uid: string) {
  const userSnap = await adminDb.collection('users').doc(uid).get();
  const userData = userSnap.data() ?? {};
  const activeCompanyId = clean(userData.activeCompanyId);
  let policy = DEFAULT_SESSION_POLICY;

  if (activeCompanyId) {
    const [policySnap, membershipSnap] = await Promise.all([
      adminDb.collection('companies').doc(activeCompanyId).collection('config').doc('security').get(),
      adminDb.collection('companies').doc(activeCompanyId).collection('users').doc(uid).get(),
    ]);
    policy = policySnap.exists
      ? normalizePolicy(policySnap.data())
      : defaultPolicyForRole(String(membershipSnap.data()?.role || ''));
  }

  return {
    activeCompanyId,
    alerts: normalizeAlerts(userData.securityAlerts),
    policy,
  };
}

async function expireInactiveSessions(uid: string, inactivityHours: number) {
  const snapshot = await adminDb.collection('users').doc(uid).collection('sessions').get();
  const now = Date.now();
  const maxInactiveMs = inactivityHours * 60 * 60 * 1000;
  const batch = adminDb.batch();
  let expiredCount = 0;

  snapshot.docs.forEach((docSnap) => {
    const data = docSnap.data();
    const status = clean(data.status) || 'active';
    const lastSeenAt = toMillis(data.lastSeenAt);
    if (status === 'active' && lastSeenAt > 0 && now - lastSeenAt > maxInactiveMs) {
      batch.set(
        docSnap.ref,
        {
          status: 'expired',
          expiredAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      expiredCount += 1;
    }
  });

  if (expiredCount > 0) {
    await batch.commit();
    await logSecurityEvent(uid, {
      action: 'SESSIONS_EXPIRED',
      description: `Expiraron ${expiredCount} sesiones por inactividad.`,
      count: expiredCount,
    });
  }
}

async function enforceActiveSessionLimit(uid: string, currentSessionId: string, policy: typeof DEFAULT_SESSION_POLICY) {
  const snapshot = await adminDb.collection('users').doc(uid).collection('sessions').get();
  const activeSessions = snapshot.docs
    .filter((docSnap) => {
      const status = clean(docSnap.data().status) || 'active';
      return status === 'active';
    })
    .sort((a, b) => toMillis(b.data().lastSeenAt) - toMillis(a.data().lastSeenAt));

  if (policy.blockSimultaneousSessions) {
    const otherActiveSessions = activeSessions.filter((docSnap) => docSnap.id !== currentSessionId);
    if (otherActiveSessions.length > 0) {
      const batch = adminDb.batch();
      otherActiveSessions.forEach((docSnap) => {
        batch.set(
          docSnap.ref,
          {
            status: 'revoked',
            revokedAt: FieldValue.serverTimestamp(),
            revokedReason: 'simultaneous_sessions_blocked',
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      });
      await batch.commit();
      await logSecurityEvent(uid, {
        action: 'SIMULTANEOUS_SESSIONS_REVOKED',
        sessionId: currentSessionId,
        count: otherActiveSessions.length,
        description: `Se revocaron ${otherActiveSessions.length} sesiones previas por politica de sesion unica.`,
      });
    }
  }

  const overflow = activeSessions.slice(policy.maxActiveSessions);
  if (overflow.length > 0) {
    const batch = adminDb.batch();
    overflow.forEach((docSnap) => {
      batch.set(
        docSnap.ref,
        {
          status: 'revoked',
          revokedAt: FieldValue.serverTimestamp(),
          revokedReason: 'max_active_sessions_exceeded',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });
    await batch.commit();
    await logSecurityEvent(uid, {
      action: 'SESSION_LIMIT_ENFORCED',
      count: overflow.length,
      description: `Se revocaron ${overflow.length} sesiones por limite de dispositivos activos.`,
    });
  }

  return { blocked: false };
}

export async function GET(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const securityContext = await getSecurityContext(decoded.uid);
    await expireInactiveSessions(decoded.uid, securityContext.policy.inactivityHours);

    const snapshot = await adminDb
      .collection('users')
      .doc(decoded.uid)
      .collection('sessions')
      .orderBy('lastSeenAt', 'desc')
      .limit(25)
      .get();
    const eventsSnapshot = await adminDb
      .collection('users')
      .doc(decoded.uid)
      .collection('security_events')
      .orderBy('createdAt', 'desc')
      .limit(25)
      .get();

    const sessions = snapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        status: clean(data.status) || 'active',
        device: data.device ?? {},
        network: data.network ?? {},
        displayLocation: clean(data.displayLocation) || null,
        preciseLocation: data.preciseLocation ?? null,
        firstSeenAt: serializeDate(data.firstSeenAt),
        lastSeenAt: serializeDate(data.lastSeenAt),
        closedAt: serializeDate(data.closedAt),
        revokedAt: serializeDate(data.revokedAt),
        expiredAt: serializeDate(data.expiredAt),
      };
    });

    const events = eventsSnapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        action: clean(data.action),
        description: clean(data.description),
        sessionId: clean(data.sessionId),
        createdAt: serializeDate(data.createdAt),
      };
    });

    return NextResponse.json({ sessions, events });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar sesiones.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const action = clean(body.action) || 'heartbeat';
    const sessionId = clean(body.sessionId);

    if (!sessionId || sessionId.length < 12 || sessionId.length > 120) {
      return NextResponse.json({ error: 'Sesion invalida.' }, { status: 400 });
    }

    const sessionRef = adminDb.collection('users').doc(decoded.uid).collection('sessions').doc(sessionId);
    const sessionSnap = await sessionRef.get();
    const securityContext = await getSecurityContext(decoded.uid);

    if (action === 'heartbeat') {
      await enforceRateLimit('session', decoded.uid);
      const existingStatus = clean(sessionSnap.data()?.status);
      const lastSeenAt = toMillis(sessionSnap.data()?.lastSeenAt);
      if (existingStatus === 'revoked' || existingStatus === 'expired') {
        return NextResponse.json({ revoked: true, session: { id: sessionId, status: existingStatus } }, { status: 403 });
      }
      if (lastSeenAt > 0 && Date.now() - lastSeenAt > securityContext.policy.inactivityHours * 60 * 60 * 1000) {
        await sessionRef.set(
          {
            status: 'expired',
            expiredAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        await logSecurityEvent(decoded.uid, {
          action: 'SESSION_EXPIRED',
          sessionId,
          description: 'Sesion expirada por inactividad.',
        });
        return NextResponse.json({ revoked: true, session: { id: sessionId, status: 'expired' } }, { status: 403 });
      }

      const sessionPayload = buildSessionPayload(request, body);
      const isNewSession = !sessionSnap.exists;
      await sessionRef.set(
        {
          uid: decoded.uid,
          status: 'active',
          firstSeenAt: sessionSnap.exists ? sessionSnap.data()?.firstSeenAt : FieldValue.serverTimestamp(),
          createdAt: sessionSnap.exists ? sessionSnap.data()?.createdAt : FieldValue.serverTimestamp(),
          ...sessionPayload,
        },
        { merge: true }
      );

      if (isNewSession) {
        const description = `${sessionPayload.device.browser} en ${sessionPayload.device.os} desde ${sessionPayload.displayLocation || sessionPayload.network.city || 'ubicacion no disponible'}.`;
        const activeSessionsSnap = await adminDb.collection('users').doc(decoded.uid).collection('sessions').get();
        const previousLocations = activeSessionsSnap.docs
          .filter((docSnap) => docSnap.id !== sessionId)
          .map((docSnap) => clean(docSnap.data().displayLocation))
          .filter(Boolean);
        const isDifferentLocation =
          previousLocations.length > 0 &&
          Boolean(sessionPayload.displayLocation) &&
          !previousLocations.includes(String(sessionPayload.displayLocation));
        const notifications = [];
        if (securityContext.alerts.notifyNewLogin || (isDifferentLocation && securityContext.alerts.notifyDifferentLocation)) {
          notifications.push(
            createLoginNotification(decoded.uid, {
              title: isDifferentLocation ? 'Inicio de sesion desde ubicacion distinta' : 'Nuevo inicio de sesion',
              description,
            })
          );
        }
        await Promise.all([
          logSecurityEvent(decoded.uid, {
            action: 'SESSION_CREATED',
            sessionId,
            description,
          }),
          ...notifications,
        ]);
      }

      const enforcement = await enforceActiveSessionLimit(decoded.uid, sessionId, securityContext.policy);
      if (enforcement.blocked) {
        return NextResponse.json({ revoked: true, session: { id: sessionId, status: 'revoked' } }, { status: 403 });
      }

      return NextResponse.json({ success: true, session: { id: sessionId, status: 'active' } });
    }

    if (action === 'close') {
      clearSessionCache(decoded.uid);
      await sessionRef.set(
        {
          uid: decoded.uid,
          status: 'closed',
          closedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      await logSecurityEvent(decoded.uid, {
        action: 'SESSION_CLOSED',
        sessionId,
        description: 'Sesion cerrada por el usuario.',
      });
      return NextResponse.json({ success: true });
    }

    if (action === 'revoke') {
      clearSessionCache(decoded.uid);
      const targetSessionId = clean(body.targetSessionId);
      if (!targetSessionId) {
        return NextResponse.json({ error: 'Sesion a revocar obligatoria.' }, { status: 400 });
      }

      await adminDb.collection('users').doc(decoded.uid).collection('sessions').doc(targetSessionId).set(
        {
          uid: decoded.uid,
          status: 'revoked',
          revokedAt: FieldValue.serverTimestamp(),
          revokedBy: decoded.uid,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      await logSecurityEvent(decoded.uid, {
        action: 'SESSION_REVOKED',
        sessionId: targetSessionId,
        description: 'Sesion revocada desde configuracion.',
      });
      if (securityContext.alerts.notifySessionRevoked) {
        await createLoginNotification(decoded.uid, {
          title: 'Sesion revocada',
          description: 'Se revoco una sesion desde configuracion de seguridad.',
        });
        // M-11: también por correo, no solo la campana dentro de la app.
        const correo = clean((await adminDb.collection('users').doc(decoded.uid).get()).data()?.email);
        if (correo) {
          await sendSessionsRevokedEmail(correo, { cantidad: 1 }).catch(() => undefined);
        }
      }
      return NextResponse.json({ success: true });
    }

    if (action === 'revoke-others') {
      clearSessionCache(decoded.uid);
      const snapshot = await adminDb.collection('users').doc(decoded.uid).collection('sessions').get();
      const batch = adminDb.batch();
      let revokedCount = 0;

      snapshot.docs.forEach((docSnap) => {
        const status = clean(docSnap.data().status) || 'active';
        if (docSnap.id !== sessionId && !['closed', 'revoked', 'expired'].includes(status)) {
          batch.set(
            docSnap.ref,
            {
              status: 'revoked',
              revokedAt: FieldValue.serverTimestamp(),
              revokedBy: decoded.uid,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
          revokedCount += 1;
        }
      });

      if (revokedCount > 0) {
        await batch.commit();
      }

      await logSecurityEvent(decoded.uid, {
        action: 'OTHER_SESSIONS_REVOKED',
        sessionId,
        count: revokedCount,
        description: `Se revocaron ${revokedCount} sesiones en otros dispositivos.`,
      });
      if (revokedCount > 0 && securityContext.alerts.notifySessionRevoked) {
        await createLoginNotification(decoded.uid, {
          title: 'Sesiones revocadas',
          description: `Se revocaron ${revokedCount} sesiones en otros dispositivos.`,
        });
        const correo = clean((await adminDb.collection('users').doc(decoded.uid).get()).data()?.email);
        if (correo) {
          await sendSessionsRevokedEmail(correo, { cantidad: revokedCount }).catch(() => undefined);
        }
      }
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Accion no valida.' }, { status: 400 });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar la sesion.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}
