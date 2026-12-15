import { NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import { authorizeLogin, AccessError } from '@/lib/internal-user';
import { writeAudit } from '@/lib/audit';
import { assertSameOrigin, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errorResponse(error: unknown) {
  const status = error instanceof AccessError ? error.status : Number((error as { status?: number })?.status || 401);
  const code = error instanceof AccessError ? error.code : String((error as { code?: string })?.code || 'AUTH_FAILED');
  const message = error instanceof Error ? error.message : 'No se pudo iniciar sesión.';
  return NextResponse.json({ ok: false, code, message }, { status });
}

export async function POST(request: Request) {
  let uid: string | null = null;
  let email: string | null = null;
  try {
    assertSameOrigin(request);
    const body = (await request.json().catch(() => ({}))) as { idToken?: unknown; code?: unknown };
    const idToken = String(body.idToken || '');
    const code = String(body.code || '');
    if (!idToken) throw new AccessError('AUTH_FAILED', 'Falta el token de inicio de sesión.', 401);

    const decoded = await adminAuth().verifyIdToken(idToken, true);
    uid = decoded.uid;
    email = decoded.email ?? null;
    const actor = await authorizeLogin(decoded, code);
    const sessionCookie = await adminAuth().createSessionCookie(idToken, {
      expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
    });

    await writeAudit({
      request,
      action: 'login',
      result: 'success',
      uid: actor.uid,
      email: actor.email,
      role: actor.role,
    });

    const response = NextResponse.json({ ok: true, user: { email: actor.email, role: actor.role } });
    response.cookies.set(SESSION_COOKIE, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_MAX_AGE_SECONDS,
    });
    return response;
  } catch (error) {
    const code = error instanceof AccessError ? error.code : 'AUTH_FAILED';
    try {
      await writeAudit({ request, action: 'access_denied', result: 'denied', uid, email, reason: code });
    } catch {
      // Si Firestore no está configurado, no se enmascara el error de autenticación.
    }
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse(error);
  }
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  let uid: string | null = null;
  let email: string | null = null;
  if (match) {
    try {
      const decoded = await adminAuth().verifySessionCookie(decodeURIComponent(match[1]), false);
      uid = decoded.uid;
      email = decoded.email ?? null;
      // No se revocan refresh tokens globales: eso cerraría también la app principal.
      // La cookie interna se limpia y el rol se revalida en cada lectura de sesión.
    } catch {
      // Cookie vencida o inválida: igual se limpia en el navegador.
    }
  }
  try {
    await writeAudit({ request, action: 'logout', result: 'success', uid, email });
  } catch {
    // El cierre de sesión no debe fallar por la bitácora.
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
