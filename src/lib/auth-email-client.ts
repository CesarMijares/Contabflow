'use client';

import type { User } from 'firebase/auth';

/**
 * Cliente de los correos de autenticación por Resend.
 * Reemplaza sendPasswordResetEmail/sendEmailVerification del SDK, cuyos
 * enlaces nativos de Firebase apuntaban a firebaseapp.com con una clave
 * web expirada.
 */

export type AuthEmailClientResult = {
  ok: boolean;
  status: string;
  message: string;
};

async function postJson(path: string, body: unknown, token?: string) {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  const data = (await response.json().catch(() => ({}))) as Partial<AuthEmailClientResult> & {
    error?: string;
  };
  return { response, data };
}

/**
 * «¿La olvidaste?»: el servidor responde siempre lo mismo exista o no la
 * cuenta. Solo lanza en error de red o límite de frecuencia (429).
 */
export async function requestPasswordResetEmail(email: string): Promise<void> {
  const { response, data } = await postJson('/api/auth/correo-clave', { email: email.trim() });
  if (response.status === 429) {
    throw new Error(data.error || 'Demasiados intentos. Intenta más tarde.');
  }
  if (!response.ok) {
    throw new Error('Error de conexión. Verifica tu internet.');
  }
}

/** Verificación para el propio correo de la sesión; devuelve si salió o no. */
export async function requestVerificationEmail(user: User): Promise<AuthEmailClientResult> {
  const token = await user.getIdToken();
  const { response, data } = await postJson('/api/auth/correo-verificacion', {}, token);
  if (response.status === 429) {
    return {
      ok: false,
      status: 'rate-limited',
      message: data.error || 'Ya enviamos varios enlaces. Espera unos minutos antes de pedir otro.',
    };
  }
  return {
    ok: Boolean(data.ok),
    status: String(data.status ?? (response.ok ? 'sent' : 'error')),
    message: String(data.message ?? data.error ?? 'No se pudo enviar el enlace. Intenta de nuevo.'),
  };
}
