import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { HttpError } from '@/lib/http-error';

/**
 * Límite de peticiones con ventana fija, guardado en Firestore (colección rate_limits).
 * Funciona entre todas las instancias serverless sin Redis. La clave se guarda como hash:
 * no queda la IP ni el uid en claro.
 *
 * Limpieza: la regla TTL de Firestore exige facturación (plan Blaze). Mientras tanto, cada
 * ~50 llamadas se borran hasta 100 registros vencidos (cleanupExpiredRateLimits). Cuando el
 * proyecto pase a Blaze, crear la política TTL sobre `rate_limits.expiresAt` y esto sobra.
 */
export type RateRule = { limit: number; windowSeconds: number };

export const RATE_RULES = {
  login: { limit: 20, windowSeconds: 600 },
  loginIp: { limit: 60, windowSeconds: 600 },
  session: { limit: 60, windowSeconds: 600 },
  companyCreate: { limit: 5, windowSeconds: 3600 },
  companyCreateIp: { limit: 15, windowSeconds: 3600 },
  sriEmit: { limit: 30, windowSeconds: 600 },
  certificate: { limit: 10, windowSeconds: 900 },
  ocr: { limit: 20, windowSeconds: 3600 },
  ocrCompanyDay: { limit: 150, windowSeconds: 86400 },
  upload: { limit: 60, windowSeconds: 600 },
  support: { limit: 10, windowSeconds: 3600 },
  supportReply: { limit: 60, windowSeconds: 3600 },
  invoiceEmail: { limit: 30, windowSeconds: 3600 },
  // Correos de autenticación por Resend (clave/verificación): por correo y por IP.
  authEmail: { limit: 5, windowSeconds: 3600 },
  authEmailIp: { limit: 20, windowSeconds: 3600 },
  mfaVerify: { limit: 6, windowSeconds: 600 },
  mfaSetup: { limit: 10, windowSeconds: 3600 },
  // Comprobantes recibidos: cada petición consulta hasta 25 claves al SRI.
  sriReceived: { limit: 120, windowSeconds: 3600 },
} satisfies Record<string, RateRule>;

const CLEANUP_PROBABILITY = 0.02;

/** Borra registros vencidos. Nunca hace fallar la petición. */
export async function cleanupExpiredRateLimits(max = 100) {
  try {
    const expired = await adminDb
      .collection('rate_limits')
      .where('expiresAt', '<', Timestamp.now())
      .limit(max)
      .get();
    if (expired.empty) return 0;
    const batch = adminDb.batch();
    expired.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    return expired.size;
  } catch {
    return 0;
  }
}

export function clientIp(request: NextRequest) {
  const forwarded = request.headers.get('x-forwarded-for');
  return (forwarded?.split(',')[0] || request.headers.get('x-real-ip') || 'desconocida').trim();
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 40);

/** Lanza HttpError 429 (code RATE_LIMITED, cabecera Retry-After) si se superó el límite. */
export async function enforceRateLimit(bucket: keyof typeof RATE_RULES, identity: string) {
  const rule: RateRule = RATE_RULES[bucket];
  const ref = adminDb.collection('rate_limits').doc(hash(`${bucket}:${identity}`));
  const now = Date.now();
  const windowMs = rule.windowSeconds * 1000;

  const result = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? (snap.data() as { count?: number; windowStart?: number }) : {};
    const sameWindow = typeof data.windowStart === 'number' && now - data.windowStart < windowMs;
    const windowStart = sameWindow ? (data.windowStart as number) : now;
    const count = (sameWindow ? Number(data.count || 0) : 0) + 1;
    if (count > rule.limit) {
      return { blocked: true, retryAfter: Math.ceil((windowStart + windowMs - now) / 1000) };
    }
    tx.set(ref, {
      bucket,
      count,
      windowStart,
      expiresAt: Timestamp.fromMillis(windowStart + windowMs + 60_000),
    });
    return { blocked: false, retryAfter: 0 };
  });

  if (Math.random() < CLEANUP_PROBABILITY) {
    void cleanupExpiredRateLimits();
  }

  if (result.blocked) {
    const minutes = Math.max(1, Math.ceil(result.retryAfter / 60));
    throw new HttpError(
      `Demasiados intentos. Espera ${minutes} minuto${minutes === 1 ? '' : 's'} y vuelve a intentar.`,
      429,
      'RATE_LIMITED',
      { 'Retry-After': String(result.retryAfter) }
    );
  }
}
