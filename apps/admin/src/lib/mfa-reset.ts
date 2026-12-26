/**
 * Reinicio acotado de la verificación en dos pasos de UN usuario.
 *
 * Caso que lo motiva: el secreto TOTP quedó cifrado con una
 * FIRMA_ENCRYPTION_KEY anterior que ya no está en el servidor
 * (MFA_SECRET_UNREADABLE) y el código de 6 dígitos nunca va a pasar.
 * La salida segura es borrar solo users/{uid}/private/mfa: al siguiente
 * ingreso, ContabFlow exige re-enrolar (MFA_ENROLL_REQUIRED) antes de
 * servir cualquier ruta de datos, así que no queda ventana sin segundo
 * factor. Los códigos de recuperación viejos mueren con el documento y
 * el enrolamiento nuevo emite 10 códigos nuevos.
 *
 * Este módulo es puro (sin red ni Firestore) para poder probarlo.
 */

export type ReinicioMfaInput = {
  email?: unknown;
  motivo?: unknown;
  confirmacion?: unknown;
};

export type ReinicioMfaValido = { email: string; motivo: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Motivo mínimo: una frase que explique por qué se reinicia (queda en auditoría). */
export const MOTIVO_MINIMO = 10;

export function validarReinicioMfa(
  input: ReinicioMfaInput,
): { ok: true; value: ReinicioMfaValido } | { ok: false; error: string } {
  const email = String(input.email ?? '').trim().toLowerCase();
  const motivo = String(input.motivo ?? '').trim();
  const confirmacion = String(input.confirmacion ?? '').trim().toLowerCase();

  if (!EMAIL_RE.test(email)) {
    return { ok: false, error: 'Escribe el correo exacto de la cuenta a reiniciar.' };
  }
  if (motivo.length < MOTIVO_MINIMO) {
    return { ok: false, error: 'El motivo es obligatorio y debe explicar el reinicio (queda en la bitácora).' };
  }
  if (confirmacion !== email) {
    return { ok: false, error: 'Para confirmar, escribe de nuevo el correo exacto de la cuenta.' };
  }
  return { ok: true, value: { email, motivo } };
}

/**
 * Campos para revocar una sesión registrada de ContabFlow al reiniciar.
 * Sin esto, una sesión con mfaVerifiedAt reciente (válido 12 h) podría
 * seguir pasando tras el re-enrolamiento sin presentar el factor nuevo.
 * `mfaVerifiedAt: null` + status revoked: session-guard y mfa-guard la
 * rechazan de inmediato. No se revocan los refresh tokens de Firebase:
 * la sesión interna del admin (cookie de 8 h, ya autenticada con el
 * segundo factor al entrar) debe sobrevivir para verificar el arreglo,
 * y el re-enrolamiento ocurre en el login normal de ContabFlow.
 */
export function documentoRevocacionSesion(ahora: Date) {
  return {
    status: 'revoked',
    mfaVerifiedAt: null,
    revokedAt: ahora,
    revokedReason: 'Reinicio de la verificación en dos pasos desde la app interna.',
  };
}
