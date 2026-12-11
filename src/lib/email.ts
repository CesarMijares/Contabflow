import { isBrowserE2E } from '@/lib/e2e-mode';
/**
 * Envío de correos transaccionales con Resend (API REST, sin SDK).
 *
 * Variables:
 * - RESEND_API_KEY  clave con permiso solo de envío.
 * - EMAIL_FROM      remitente verificado en Resend, p. ej. "ContabFlow <facturas@iatalenthub.com>".
 * - EMAIL_ALLOWLIST (fuera de producción) direcciones permitidas, separadas por coma;
 *                   "*" al final del usuario acepta subdirecciones: pruebascontabflow+*@iatalenthub.com.
 *
 * Fuera de producción (VERCEL_ENV distinto de "production") solo se envía a la lista
 * permitida, para que staging nunca escriba a clientes reales.
 */

export type EmailAttachment = { filename: string; content: Uint8Array | Buffer | string; contentType?: string };

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
  replyTo?: string;
  /** Evita duplicados si el mismo envío se reintenta (Resend: Idempotency-Key). */
  idempotencyKey?: string;
};

export type EmailResult =
  | { status: 'sent'; id: string }
  | { status: 'skipped'; reason: string }
  | { status: 'error'; error: string };

export type EmailTransport = (message: EmailMessage & { from: string }) => Promise<{ id: string }>;

const DEFAULT_ALLOWLIST = 'pruebascontabflow@iatalenthub.com,pruebascontabflow+*@iatalenthub.com';

export const isValidEmail = (value: unknown) =>
  typeof value === 'string' && value.length <= 254 && /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i.test(value.trim());

export function isProductionEnv(env: NodeJS.ProcessEnv = process.env) {
  return env.VERCEL_ENV === 'production';
}

export function isAllowedRecipient(email: string, env: NodeJS.ProcessEnv = process.env) {
  if (isProductionEnv(env)) return true;
  const target = email.trim().toLowerCase();
  const patterns = (env.EMAIL_ALLOWLIST || DEFAULT_ALLOWLIST)
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  return patterns.some((pattern) => {
    if (!pattern.includes('*')) return pattern === target;
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^@]*');
    return new RegExp(`^${escaped}$`).test(target);
  });
}

const resendTransport: EmailTransport = async (message) => {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY no está configurada.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: message.from,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      attachments: (message.attachments ?? []).map((a) => ({
        filename: a.filename,
        content: typeof a.content === 'string' ? a.content : Buffer.from(a.content).toString('base64'),
        ...(a.contentType ? { content_type: a.contentType } : {}),
      })),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => null)) as { id?: string; message?: string; name?: string } | null;
  if (!response.ok || !body?.id) {
    const detalle = [body?.name, body?.message].filter(Boolean).join(': ') || 'sin detalle';
    // Nunca incluye la clave: solo el código HTTP y el mensaje que devuelve Resend.
    throw new Error(`Resend respondió ${response.status} (${detalle}). Remitente usado: ${message.from}`);
  }
  return { id: body.id };
};

/** Permite reemplazar el envío real en pruebas. */
// Pruebas de navegador (solo con emuladores, nunca en Vercel): el correo no sale.
const e2eTransport: EmailTransport = async () => ({ id: `e2e-${Date.now()}` });
let transport: EmailTransport = isBrowserE2E() ? e2eTransport : resendTransport;
export function setEmailTransportForTests(next: EmailTransport | null) {
  transport = next ?? resendTransport;
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const to = message.to.trim();
  if (!isValidEmail(to)) return { status: 'skipped', reason: 'El destinatario no tiene un correo válido.' };
  if (!isAllowedRecipient(to)) {
    return { status: 'skipped', reason: `Fuera de producción solo se envía a correos permitidos (${to} no lo está).` };
  }
  const from = process.env.EMAIL_FROM;
  if (!from || (transport === resendTransport && !process.env.RESEND_API_KEY)) {
    return { status: 'skipped', reason: 'El envío de correos no está configurado (RESEND_API_KEY y EMAIL_FROM).' };
  }
  try {
    const { id } = await transport({ ...message, to, from });
    return { status: 'sent', id };
  } catch (error) {
    return { status: 'error', error: error instanceof Error ? error.message : String(error) };
  }
}

export const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
