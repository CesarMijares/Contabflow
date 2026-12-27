import { normalizeBillingPlan, type BillingPlan } from '@/lib/billing';
import { PLAN_CATALOG } from '@/lib/plan-matrix';

/**
 * Plan con el que nace una empresa nueva (cierre M-15 de la matriz de mejora).
 *
 * El plan NUNCA viene del cliente: antes POST /api/company/create aceptaba
 * `plan` en el cuerpo y la provisión lo activaba 30 días como
 * basic/pro/enterprise sin validar pago en esa ruta.
 *
 * Reglas en servidor:
 * - Dueño con plan pagado vigente: la empresa nueva hereda ese plan y su
 *   mismo vencimiento (el plan se aplica al dueño y a sus empresas). Crear
 *   otra empresa no extiende ni degrada el plan del perfil.
 * - Primera empresa sin plan pagado: prueba fresca de 14 días.
 * - Empresa adicional en prueba: hereda el vencimiento de la prueba actual;
 *   crear empresas no renueva la prueba.
 * - Plan pagado o prueba vencidos con empresas ya creadas: no se crea otra
 *   hasta renovar.
 * - Límite de empresas propias por plan: trial y basic hasta 3 (precio
 *   definido: Básico hasta 3 empresas), pro y enterprise sin límite.
 */

export const PLAN_COMPANY_LIMITS: Record<BillingPlan, number | null> = {
  trial: PLAN_CATALOG.trial.companyLimit,
  basic: PLAN_CATALOG.basic.companyLimit,
  pro: PLAN_CATALOG.pro.companyLimit,
  enterprise: PLAN_CATALOG.enterprise.companyLimit,
};

export type CompanyCreationProfile = {
  plan?: unknown;
  planExpiresAt?: unknown;
};

export type CompanyCreationDecision =
  | { ok: true; plan: BillingPlan; planExpiresAt?: Date }
  | { ok: false; status: 402; code: string; message: string };

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  const maybeTimestamp = value as { toDate?: () => Date };
  if (typeof maybeTimestamp.toDate === 'function') return maybeTimestamp.toDate();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function resolveCompanyCreationPlan(
  profile: CompanyCreationProfile | null | undefined,
  ownedCompanyCount: number,
  now = new Date()
): CompanyCreationDecision {
  const currentPlan = normalizeBillingPlan(
    typeof profile?.plan === 'string' ? profile.plan : null
  );
  const currentExpiry = toDate(profile?.planExpiresAt);
  const isPaid = currentPlan !== 'trial';
  const isActive = currentExpiry !== null && currentExpiry.getTime() > now.getTime();

  const effectivePlan: BillingPlan = isPaid && isActive ? currentPlan : 'trial';

  // Con empresas ya creadas y sin plan vigente, primero se renueva:
  // el mensaje correcto es plan vencido, no límite de empresas.
  if (ownedCompanyCount > 0 && !isActive) {
    return {
      ok: false,
      status: 402,
      code: 'PLAN_EXPIRED',
      message: isPaid
        ? 'Tu plan está vencido. Renueva tu plan para crear otra empresa.'
        : 'Tu prueba de 14 días terminó. Elige un plan para crear otra empresa.',
    };
  }

  const limit = PLAN_COMPANY_LIMITS[effectivePlan];
  if (limit !== null && ownedCompanyCount >= limit) {
    return {
      ok: false,
      status: 402,
      code: 'PLAN_COMPANY_LIMIT',
      message: `Tu plan permite hasta ${limit} empresas y ya las tienes creadas. Sube de plan para crear otra empresa.`,
    };
  }

  if (isPaid && isActive) {
    // Hereda el plan pagado con su mismo vencimiento: ni se extiende ni se degrada.
    return { ok: true, plan: currentPlan, planExpiresAt: currentExpiry ?? undefined };
  }

  if (ownedCompanyCount === 0) {
    // Primera empresa: prueba fresca de 14 días (la ventana la calcula la provisión).
    return { ok: true, plan: 'trial' };
  }

  if (!isPaid && isActive) {
    // Empresa adicional dentro de la prueba: mismo vencimiento, sin renovar la prueba.
    return { ok: true, plan: 'trial', planExpiresAt: currentExpiry ?? undefined };
  }

  return {
    ok: false,
    status: 402,
    code: 'PLAN_EXPIRED',
    message: isPaid
      ? 'Tu plan está vencido. Renueva tu plan para crear otra empresa.'
      : 'Tu prueba de 14 días terminó. Elige un plan para crear otra empresa.',
  };
}
