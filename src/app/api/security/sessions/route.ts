import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeDate(value: any) {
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
    latitude,
    longitude,
    accuracyMeters: Number.isFinite(accuracyMeters) ? accuracyMeters : null,
    isPreciseWithinFiveMeters: Number.isFinite(accuracyMeters) && accuracyMeters <= 5,
    capturedAt: clean(data.capturedAt) || new Date().toISOString(),
  };
}

function buildSessionPayload(request: NextRequest, body: Record<string, unknown>) {
  const userAgent = clean(request.headers.get('user-agent')) || 'unknown';
  return {
    device: parseDevice(userAgent),
    network: {
      ip: getClientIp(request),
      ...getHeaderLocation(request),
    },
    preciseLocation: normalizePreciseLocation(body.location),
    lastSeenAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

export async function GET(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const snapshot = await adminDb
      .collection('users')
      .doc(decoded.uid)
      .collection('sessions')
      .orderBy('lastSeenAt', 'desc')
      .limit(25)
      .get();

    const sessions = snapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        status: clean(data.status) || 'active',
        device: data.device ?? {},
        network: data.network ?? {},
        preciseLocation: data.preciseLocation ?? null,
        firstSeenAt: serializeDate(data.firstSeenAt),
        lastSeenAt: serializeDate(data.lastSeenAt),
        closedAt: serializeDate(data.closedAt),
        revokedAt: serializeDate(data.revokedAt),
      };
    });

    return NextResponse.json({ sessions });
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
      if (existingStatus === 'revoked') {
        return NextResponse.json({ revoked: true, session: { id: sessionId, status: 'revoked' } }, { status: 403 });
      }

      await sessionRef.set(
        {
          uid: decoded.uid,
          status: 'active',
          firstSeenAt: sessionSnap.exists ? sessionSnap.data()?.firstSeenAt : FieldValue.serverTimestamp(),
          createdAt: sessionSnap.exists ? sessionSnap.data()?.createdAt : FieldValue.serverTimestamp(),
          ...buildSessionPayload(request, body),
        },
        { merge: true }
      );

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
