import { escapeHtml, sendEmail, type EmailResult } from '@/lib/email';
import { rewriteAuthActionLink } from '@/lib/auth-action-link';

/**
 * Correos de autenticación (clave y verificación) enviados por Resend.
 *
 * Antes salían por el correo nativo de Firebase, cuyos enlaces apuntan a
 * `<proyecto>.firebaseapp.com/__/auth/action` con una clave web expirada
 * («API key expired») y la consola rechazó guardar la URL de acción
 * personalizada. Ahora el servidor genera el enlace con el Admin SDK, lo
 * reescribe al handler propio `/auth/action` (ver auth-action-link.ts) y lo
 * envía con Resend, igual que las invitaciones (PR #126/#127).
 *
 * Anti-enumeración: la respuesta pública de «¿La olvidaste?» es siempre la
 * misma exista o no la cuenta, y el estado interno del envío (sent/skipped/
 * error) nunca se devuelve en ese flujo. En verificación con sesión, la
 * persona pide el enlace para su propio correo y sí se le dice si salió.
 */

export type AuthEmailKind = 'clave' | 'verificacion';

export const GENERIC_RESET_MESSAGE =
  'Si el correo tiene una cuenta, te enviamos un enlace para crear una contraseña nueva.';

export function buildPasswordResetEmail(link: string) {
  const subject = 'Crea una contraseña nueva en ContabFlow';
  const text = [
    'Hola:',
    '',
    'Pediste crear una contraseña nueva para tu cuenta de ContabFlow.',
    '',
    `Abre este enlace y elige tu contraseña: ${link}`,
    '',
    'El enlace es personal, vence en 1 hora y solo sirve una vez: no lo compartas. Si ya venció, pide otro desde «¿La olvidaste?» en la pantalla de ingreso.',
    '',
    'Si no pediste este cambio, ignora este correo: tu contraseña actual sigue igual.',
    '',
    '— ContabFlow',
  ].join('\n');
  const html = [
    '<p>Hola:</p>',
    '<p>Pediste crear una contraseña nueva para tu cuenta de ContabFlow.</p>',
    `<p><a href="${escapeHtml(link)}">Crea tu contraseña nueva</a></p>`,
    '<p>El enlace es personal, vence en 1 hora y solo sirve una vez: no lo compartas. Si ya venció, pide otro desde «¿La olvidaste?» en la pantalla de ingreso.</p>',
    '<p>Si no pediste este cambio, ignora este correo: tu contraseña actual sigue igual.</p>',
    '<p>— ContabFlow</p>',
  ].join('\n');
  return { subject, html, text };
}

export function buildVerificationEmail(link: string) {
  const subject = 'Confirma tu correo en ContabFlow';
  const text = [
    'Hola:',
    '',
    'Confirma este correo para terminar de activar tu cuenta de ContabFlow.',
    '',
    `Abre este enlace para confirmarlo: ${link}`,
    '',
    'El enlace es personal, vence en 1 hora y solo sirve una vez: no lo compartas. Si ya venció, pide otro desde la pantalla «Confirma tu correo».',
    '',
    'Si no creaste una cuenta en ContabFlow, ignora este correo.',
    '',
    '— ContabFlow',
  ].join('\n');
  const html = [
    '<p>Hola:</p>',
    '<p>Confirma este correo para terminar de activar tu cuenta de ContabFlow.</p>',
    `<p><a href="${escapeHtml(link)}">Confirma tu correo</a></p>`,
    '<p>El enlace es personal, vence en 1 hora y solo sirve una vez: no lo compartas. Si ya venció, pide otro desde la pantalla «Confirma tu correo».</p>',
    '<p>Si no creaste una cuenta en ContabFlow, ignora este correo.</p>',
    '<p>— ContabFlow</p>',
  ].join('\n');
  return { subject, html, text };
}

export async function sendAuthEmail(
  kind: AuthEmailKind,
  to: string,
  link: string
): Promise<EmailResult> {
  const { subject, html, text } =
    kind === 'clave' ? buildPasswordResetEmail(link) : buildVerificationEmail(link);
  return sendEmail({ to, subject, html, text });
}

/** Estado del envío tal como lo ve la UI con sesión: nunca se afirma un envío que no salió. */
export function authEmailStatus(result: EmailResult): {
  status: EmailResult['status'];
  message: string;
} {
  if (result.status === 'sent') {
    return { status: 'sent', message: 'Enviamos un nuevo enlace a tu correo. Revisa también spam o promociones.' };
  }
  if (result.status === 'skipped') {
    return {
      status: 'skipped',
      message: 'El correo no salió porque el envío no está configurado. Avisa a soporte de ContabFlow.',
    };
  }
  return {
    status: 'error',
    message: 'El correo no salió. Intenta de nuevo en unos minutos o avisa a soporte de ContabFlow.',
  };
}

export type AuthEmailUser = {
  email: string;
  emailVerified: boolean;
  disabled: boolean;
};

export type AuthEmailOutcome =
  | 'sent'
  | 'skipped'
  | 'error'
  | 'not-found'
  | 'already-verified'
  | 'disabled'
  | 'invalid-email';

export type AuthEmailDeps = {
  /** Busca la cuenta por correo; null si no existe. */
  getUserByEmail: (email: string) => Promise<AuthEmailUser | null>;
  /** Genera el enlace con el Admin SDK (todavía apunta a firebaseapp.com). */
  generateLink: (kind: AuthEmailKind, email: string) => Promise<string>;
  /** Envía el correo ya con el enlace reescrito. */
  send: (kind: AuthEmailKind, email: string, link: string) => Promise<EmailResult>;
  /** Auditoría sin enlaces ni tokens; nunca debe hacer fallar el flujo. */
  audit?: (kind: AuthEmailKind, email: string, outcome: AuthEmailOutcome) => Promise<void>;
};

/**
 * Núcleo compartido de clave y verificación. Devuelve el resultado interno;
 * quien llama decide qué mostrar (genérico en público, honesto con sesión).
 * El enlace siempre se reescribe a `/auth/action` del origen dado.
 */
export async function processAuthEmailRequest(
  kind: AuthEmailKind,
  rawEmail: string,
  origin: string,
  deps: AuthEmailDeps
): Promise<{ outcome: AuthEmailOutcome; result?: EmailResult }> {
  const email = String(rawEmail ?? '').trim().toLowerCase();
  const finish = async (outcome: AuthEmailOutcome, result?: EmailResult) => {
    try {
      await deps.audit?.(kind, email, outcome);
    } catch {
      // La auditoría nunca bloquea el correo.
    }
    return { outcome, result };
  };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return finish('invalid-email');

  let user: AuthEmailUser | null;
  try {
    user = await deps.getUserByEmail(email);
  } catch {
    return finish('error');
  }
  if (!user) return finish('not-found');
  if (user.disabled) return finish('disabled');
  if (kind === 'verificacion' && user.emailVerified) return finish('already-verified');

  try {
    const generated = await deps.generateLink(kind, email);
    const link = rewriteAuthActionLink(generated, origin);
    const result = await deps.send(kind, email, link);
    return finish(result.status, result);
  } catch {
    return finish('error');
  }
}

/** Aviso tras cambiar la contraseña (M-01): si no fue la persona, debe actuar ya. */
export function buildPasswordChangedEmail() {
  const subject = 'Tu contraseña de ContabFlow cambió';
  const text = [
    'Hola:',
    '',
    'La contraseña de tu cuenta de ContabFlow se cambió hace un momento y cerramos todas tus sesiones abiertas en otros dispositivos.',
    '',
    'Si fuiste tú, entra con tu contraseña nueva. Si no fuiste tú, pide un enlace nuevo desde «¿La olvidaste?» en la pantalla de ingreso y avisa a soporte de inmediato.',
    '',
    '— ContabFlow',
  ].join('\n');
  const html = [
    '<p>Hola:</p>',
    '<p>La contraseña de tu cuenta de ContabFlow se cambió hace un momento y cerramos todas tus sesiones abiertas en otros dispositivos.</p>',
    '<p>Si fuiste tú, entra con tu contraseña nueva. Si no fuiste tú, pide un enlace nuevo desde «¿La olvidaste?» en la pantalla de ingreso y avisa a soporte de inmediato.</p>',
    '<p>— ContabFlow</p>',
  ].join('\n');
  return { subject, html, text };
}

export async function sendPasswordChangedEmail(to: string): Promise<EmailResult> {
  const { subject, html, text } = buildPasswordChangedEmail();
  return sendEmail({ to, subject, html, text });
}
