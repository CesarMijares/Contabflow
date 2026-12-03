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
