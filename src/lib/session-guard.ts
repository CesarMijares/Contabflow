import { NextRequest } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const clean = (value: unknown) => String(value ?? '').trim();

class SessionGuardError extends Error {
  code = 'SESSION_REQUIRED';
  status = 401;
}

function throwSessionError(message: string): never {
  throw new SessionGuardError(message);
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

export async function requireActiveSession(request: NextRequest, uid: string) {
  const sessionId = clean(request.headers.get('x-contabflow-session-id'));
  if (!sessionId) {
    throwSessionError('Sesion activa obligatoria.');
  }

  const sessionSnap = await adminDb.collection('users').doc(uid).collection('sessions').doc(sessionId).get();
  if (!sessionSnap.exists) {
    throwSessionError('Sesion no registrada.');
  }

  const session = sessionSnap.data() ?? {};
  const status = clean(session.status) || 'active';
  if (status !== 'active') {
    throwSessionError('Sesion revocada o expirada.');
  }

  const lastSeenAt = toMillis(session.lastSeenAt);
  if (!lastSeenAt || Date.now() - lastSeenAt > SESSION_MAX_AGE_MS) {
    throwSessionError('Sesion expirada por inactividad.');
  }

  return { sessionId };
}
