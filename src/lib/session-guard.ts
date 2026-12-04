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

/** Sesiones ya comprobadas en esta instancia (uid:sesión → válida hasta). Revocar tarda ≤30 s. */
const verifiedSessions = new Map<string, number>();
const SESSION_CACHE_MS = 30_000;

export function clearSessionCache(uid?: string) {
  if (!uid) return verifiedSessions.clear();
  for (const key of verifiedSessions.keys()) if (key.startsWith(`${uid}:`)) verifiedSessions.delete(key);
}

/** Lanza 401 SESSION_REQUIRED si la sesión no existe, fue revocada o venció por inactividad. */
export async function assertActiveSession(uid: string, rawSessionId: string | null | undefined) {
  const sessionId = clean(rawSessionId);
  if (!sessionId) {
    throwSessionError('Sesion activa obligatoria.');
  }

  const key = `${uid}:${sessionId}`;
  const cachedUntil = verifiedSessions.get(key);
  if (cachedUntil && cachedUntil > Date.now()) return { sessionId };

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

  verifiedSessions.set(key, Date.now() + SESSION_CACHE_MS);
  return { sessionId };
}

export async function requireActiveSession(request: NextRequest, uid: string) {
  return assertActiveSession(uid, request.headers.get('x-contabflow-session-id'));
}
