import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse } from '@/lib/http-error';
import { clientIp, enforceRateLimit } from '@/lib/rate-limit';
import { GENERIC_RESET_MESSAGE } from '@/lib/auth-email';
import { processAuthEmail } from '@/lib/auth-email-server';

/**
 * «¿La olvidaste?» por Resend. Antes el cliente llamaba sendPasswordResetEmail
 * y el correo nativo de Firebase llevaba a firebaseapp.com con una clave web
 * expirada. Ahora el enlace se genera en el servidor, se reescribe a
 * /auth/action y sale por Resend.
 *
 * Anti-enumeración: la respuesta es siempre la misma exista o no la cuenta y
 * haya salido o no el correo; el resultado interno solo queda en auditoría.
 * Lo único que se revela es el límite de frecuencia (429), que no dice nada
 * sobre si el correo está registrado.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown };
    const email = String(body.email ?? '').trim().toLowerCase();
    const ip = clientIp(request);

    await enforceRateLimit('authEmailIp', ip);
    if (email) await enforceRateLimit('authEmail', email);

    await processAuthEmail('clave', email, ip);
    return NextResponse.json({ ok: true, message: GENERIC_RESET_MESSAGE });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    // Ni siquiera un fallo del servidor debe filtrar si la cuenta existe.
    return NextResponse.json({ ok: true, message: GENERIC_RESET_MESSAGE });
  }
}
