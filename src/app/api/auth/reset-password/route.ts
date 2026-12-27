import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { accessDeniedResponse } from '@/lib/http-error';
import { clientIp, enforceRateLimit } from '@/lib/rate-limit';
import { revokeSessions } from '@/lib/session-revocation';
import { sendPasswordChangedEmail } from '@/lib/auth-email';

/**
 * Guardar la contraseña nueva desde el enlace de recuperación (M-01).
 *
 * Antes el cliente llamaba confirmPasswordReset directo a Firebase y las
 * sesiones abiertas en otros dispositivos seguían vivas: si alguien había
 * entrado a la cuenta, recuperar la clave no lo sacaba. Ahora el servidor
 * aplica el código contra Identity Toolkit y, si sale bien, revoca todas
 * las sesiones y tokens de la cuenta y avisa por correo.
 *
 * El código oobCode es la prueba: sin un enlace válido no se cambia nada.
 * La contraseña viaja solo en esta petición HTTPS y nunca se registra.
 */

const ERRORES: Record<string, { status: number; error: string; code: string }> = {
  EXPIRED_OOB_CODE: { status: 400, error: 'El enlace venció. Pide uno nuevo.', code: 'auth/expired-action-code' },
  INVALID_OOB_CODE: { status: 400, error: 'El enlace ya se usó o está incompleto.', code: 'auth/invalid-action-code' },
  USER_DISABLED: { status: 403, error: 'Esta cuenta está deshabilitada.', code: 'auth/user-disabled' },
  WEAK_PASSWORD: {
    status: 400,
    error: 'Esa contraseña es muy fácil de adivinar. Prueba con otra.',
    code: 'auth/weak-password',
  },
};

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      oobCode?: unknown;
      newPassword?: unknown;
    };
    const oobCode = String(body.oobCode ?? '').trim();
    const newPassword = String(body.newPassword ?? '');

    await enforceRateLimit('authEmailIp', clientIp(request));

    if (!oobCode) {
      return NextResponse.json(
        { error: 'El enlace está incompleto. Ábrelo otra vez desde el correo.', code: 'auth/invalid-action-code' },
        { status: 400 }
      );
    }
    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: 'La contraseña debe tener al menos 8 caracteres.', code: 'auth/weak-password' },
        { status: 400 }
      );
    }

    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'No se pudo guardar la contraseña. Pide otro enlace e inténtalo de nuevo.' },
        { status: 500 }
      );
    }

    const respuesta = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oobCode, newPassword }),
      }
    );
    const resultado = (await respuesta.json().catch(() => null)) as {
      email?: string;
      error?: { message?: string };
    } | null;

    if (!respuesta.ok) {
      const clave = String(resultado?.error?.message || '').split(' ')[0];
      const conocido = ERRORES[clave];
      if (conocido) {
        return NextResponse.json({ error: conocido.error, code: conocido.code }, { status: conocido.status });
      }
      return NextResponse.json(
        { error: 'No se pudo guardar la contraseña. Pide otro enlace e inténtalo de nuevo.' },
        { status: 400 }
      );
    }

    const email = String(resultado?.email || '').trim().toLowerCase();
    // M-01: sacar a quien tenga sesiones abiertas y avisar. Si algo de esto
    // falla, la contraseña ya cambió: se registra y no se bloquea a la persona.
    if (email) {
      try {
        const usuario = await adminAuth.getUserByEmail(email);
        await revokeSessions({
          db: adminDb,
          auth: adminAuth,
          scope: { tipo: 'usuario', uid: usuario.uid },
          aplicar: true,
          motivo: 'contrasena_restablecida',
        });
      } catch (error) {
        console.error('No se pudieron revocar sesiones tras restablecer la contraseña:', error);
      }
      await sendPasswordChangedEmail(email).catch((error) => {
        console.error('No se pudo enviar el aviso de cambio de contraseña:', error);
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    console.error('Error restableciendo la contraseña:', error);
    return NextResponse.json(
      { error: 'No se pudo guardar la contraseña. Pide otro enlace e inténtalo de nuevo.' },
      { status: 500 }
    );
  }
}
