import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const SESSION_MAX_INACTIVE_MS = 72 * 60 * 60 * 1000;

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

  return adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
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

async function expireInactiveSessions(uid: string) {
  const snapshot = await adminDb.collection('users').doc(uid).collection('sessions').get();
  const now = Date.now();
  const batch = adminDb.batch();
  let expiredCount = 0;

  snapshot.docs.forEach((docSnap) => {
    const data = docSnap.data();
    const status = clean(data.status) || 'active';
    const lastSeenAt = toMillis(data.lastSeenAt);
    if (status === 'active' && lastSeenAt > 0 && now - lastSeenAt > SESSION_MAX_INACTIVE_MS) {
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

export async function GET(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    await expireInactiveSessions(decoded.uid);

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
    return NextResponse.json(
      { error: error.message || 'No se pudo cargar sesiones.' },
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

    if (action === 'heartbeat') {
      const existingStatus = clean(sessionSnap.data()?.status);
      const lastSeenAt = toMillis(sessionSnap.data()?.lastSeenAt);
      if (existingStatus === 'revoked' || existingStatus === 'expired') {
        return NextResponse.json({ revoked: true, session: { id: sessionId, status: existingStatus } }, { status: 403 });
      }
      if (lastSeenAt > 0 && Date.now() - lastSeenAt > SESSION_MAX_INACTIVE_MS) {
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
        await Promise.all([
          logSecurityEvent(decoded.uid, {
            action: 'SESSION_CREATED',
            sessionId,
            description,
          }),
          createLoginNotification(decoded.uid, {
            title: 'Nuevo inicio de sesion',
            description,
          }),
        ]);
      }

      return NextResponse.json({ success: true, session: { id: sessionId, status: 'active' } });
    }

    if (action === 'close') {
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
      return NextResponse.json({ success: true });
    }

    if (action === 'revoke-others') {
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
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Accion no valida.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo actualizar la sesion.' },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}
