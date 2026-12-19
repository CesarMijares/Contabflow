import { NextResponse } from 'next/server';

/**
 * Clasifica errores de autenticación/autorización para responder con el código HTTP correcto
 * (401 sin sesión o token inválido, 402 plan/suscripción, 403 sin permiso, 429 demasiadas
 * peticiones) en lugar de 500. Los 500 quedan solo para fallas reales del servidor.
 */
export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public headers?: Record<string, string>
  ) {
    super(message);
  }
}

const UNAUTHORIZED = [
  /^no autorizado/i,
  /firebase id token/i,
  /decoding firebase/i,
  /token (inv[aá]lido|expirado|revocado)/i,
  /^sesi[oó]n (activa obligatoria|no registrada|revocada|expirada)/i,
];
const PAYMENT_REQUIRED = [/vigencia del plan/i, /suscripci[oó]n actual no permite/i, /requiere (el )?plan/i, /actualiza tu plan/i];
const FORBIDDEN = [
  /no tienes acceso/i,
  /no tienes permisos?/i,
  /tu rol no permite/i,
  /no pertenece a la empresa/i,
  /suspendida o inactiva/i,
];

export function classifyAccessError(error: unknown): number | null {
  const e = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  if (!e) return null;
  if (typeof e.status === 'number') return [401, 402, 403, 429].includes(e.status) ? e.status : null;
  const code = String(e.code ?? '');
  if (code.startsWith('auth/') || code === 'AUTH-001' || code === 'SESSION_REQUIRED') return 401;
  if (code === 'AUTH-002') return 403;
  if (code === 'PLAN_EXPIRED') return 402;
  if (code.startsWith('MFA_')) return code === 'MFA_ENROLL_REQUIRED' ? 403 : 401;
  if (code === 'RATE_LIMITED') return 429;
  const message = String(e.message ?? '').replace(/^Error Contable:\s*/i, '');
  if (UNAUTHORIZED.some((r) => r.test(message))) return 401;
  if (PAYMENT_REQUIRED.some((r) => r.test(message))) return 402;
  if (FORBIDDEN.some((r) => r.test(message))) return 403;
  if (/content-type was not one of/i.test(message)) return 400;
  return null;
}

/** Si el error es de acceso devuelve la respuesta HTTP adecuada; si no, null. */
export function accessDeniedResponse(error: unknown): NextResponse | null {
  const status = classifyAccessError(error);
  if (!status) return null;
  const e = error as { message?: string; code?: string; headers?: Record<string, string> };
  const message = String(e?.message || 'Acceso denegado.').replace(/^Error Contable:\s*/i, '');
  return NextResponse.json(
    {
      error:
        status === 401 && /firebase|decoding/i.test(message)
          ? 'Token invalido o expirado.'
          : status === 400
            ? 'Formato de envío inválido.'
            : message,
      code: e?.code,
    },
    { status, headers: e?.headers }
  );
}

/**
 * Mensajes que vienen de librerías o de la infraestructura (Firestore, gRPC, red, errores de
 * JavaScript) y que no deben llegar al navegador: revelan estructura interna y no ayudan al usuario.
 * Los mensajes de negocio escritos en la app (en español) sí se muestran.
 */
const INTERNAL_MESSAGE_PATTERNS = [
  /^\d+\s+[A-Z_]+:/, // códigos gRPC de Firestore: "9 FAILED_PRECONDITION: ..."
  /\b(TypeError|ReferenceError|SyntaxError|RangeError)\b/,
  /\b(Cannot read|Cannot set|is not a function|is not defined|is not iterable|Unexpected token|undefined|null)\b/,
  /\b(ECONN\w*|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|fetch failed|network)\b/i,
  /\b(firestore|firebase|grpc|googleapis|deadline exceeded|PERMISSION_DENIED|FAILED_PRECONDITION|RESOURCE_EXHAUSTED|INTERNAL|UNAVAILABLE)\b/i,
  /\bValue for argument\b|\bDocumentReference\b|\bFieldValue\b|\bcollection\(/,
  /https?:\/\//i,
  /(^|\s)\/(home|var|tmp|app|usr|opt|vercel)\//,
  /\bat\s+\S+\s+\(/, // trazas de pila
  /unable to authenticate data|Unsupported state/i, // AES-GCM de Node: clave de cifrado distinta
];

export function isInternalErrorMessage(message: string) {
  return INTERNAL_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * Mensaje para la respuesta JSON de un error. Si es interno, se registra completo en los logs
 * del servidor con una referencia corta y el usuario ve `fallback (ref. XXXXXX)`.
 */
export function safeErrorMessage(error: unknown, fallback = 'Ocurrió un error inesperado.') {
  const message = String((error as { message?: unknown } | null)?.message ?? '').trim();
  if (!message) return fallback;
  if (!isInternalErrorMessage(message) && message.length <= 300) return message;
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  console.error(`[error ref ${ref}]`, error);
  return `${fallback} (ref. ${ref})`;
}
