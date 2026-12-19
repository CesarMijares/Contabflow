import 'server-only';
import { cookies } from 'next/headers';
import { adminAuth } from './firebase-admin';
import { authorizeSession, type InternalActor } from './internal-user';

export const SESSION_COOKIE = 'contabflow_internal_session';
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

export async function getCurrentActor(): Promise<InternalActor | null> {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  const decoded = await adminAuth().verifySessionCookie(cookie, true);
  return authorizeSession(decoded);
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin) return;
  const host = request.headers.get('host');
  if (!host || new URL(origin).host !== host) {
    throw Object.assign(new Error('Origen no permitido.'), { status: 403, code: 'ORIGIN_NOT_ALLOWED' });
  }
}
