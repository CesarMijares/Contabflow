import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse } from '@/lib/http-error';
import { clientIp, enforceRateLimit } from '@/lib/rate-limit';
import { rawAdminAuth } from '@/lib/firebase-admin';
import { authEmailStatus } from '@/lib/auth-email';
import { processAuthEmail } from '@/lib/auth-email-server';

/**
 * Reenvío de verificación de correo por Resend, con sesión.
 *
 * Solo para el propio correo de la sesión (registro recién creado, login con
 * correo sin confirmar y pantalla «Confirma tu correo»): el correo sale del
 * token verificado, nunca del cuerpo, así nadie pide enlaces para otra
 * persona. Se usa rawAdminAuth porque la cuenta aún no confirma su correo ni
 * pasa la verificación en dos pasos. Como es su propio correo, la respuesta
 * sí dice con honestidad si el envío salió, quedó skipped o dio error.
 */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }
    const decoded = await rawAdminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const email = String(decoded.email ?? '').trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ error: 'Tu sesión no tiene un correo asociado.' }, { status: 400 });
    }

    const ip = clientIp(request);
    await enforceRateLimit('authEmailIp', ip);
    await enforceRateLimit('authEmail', email);

    const { outcome, result } = await processAuthEmail('verificacion', email, ip);
    if (outcome === 'already-verified') {
      return NextResponse.json({
        ok: true,
        status: 'already-verified',
        message: 'Tu correo ya está confirmado. Ya puedes entrar.',
      });
    }
    if (result) {
      const estado = authEmailStatus(result);
      return NextResponse.json({ ok: estado.status === 'sent', ...estado });
    }
    return NextResponse.json(
      { ok: false, status: 'error', message: 'El correo no salió. Intenta de nuevo en unos minutos.' },
      { status: 502 }
    );
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json(
      { error: 'No se pudo enviar el enlace. Intenta de nuevo.' },
      { status: 500 }
    );
  }
}
