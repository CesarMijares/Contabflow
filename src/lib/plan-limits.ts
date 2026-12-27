import { adminDb } from '@/lib/firebase-admin';
import { normalizeApiPlan, type ApiPlan } from '@/lib/api-access';
import { HttpError } from '@/lib/http-error';
import { PLAN_CATALOG } from '@/lib/plan-matrix';

/**
 * Usuarios por empresa según el plan (incluye al dueño y a las invitaciones
 * pendientes). Sale de la matriz única de planes (plan-matrix.ts):
 * trial 2, Básico 2, Profesional 5, Empresarial 15.
 */
export const PLAN_USER_LIMITS: Record<ApiPlan, number> = {
  trial: PLAN_CATALOG.trial.userLimit,
  basic: PLAN_CATALOG.basic.userLimit,
  pro: PLAN_CATALOG.pro.userLimit,
  enterprise: PLAN_CATALOG.enterprise.userLimit,
};

/** Estados de membresía que NO ocupan un cupo. */
const INACTIVE_MEMBER_STATUSES = new Set(['inactive', 'disabled', 'removed', 'suspended', 'revoked', 'invitado']);

export function memberOccupiesSeat(status: unknown) {
  return !INACTIVE_MEMBER_STATUSES.has(String(status || 'active').trim().toLowerCase());
}

export async function getCompanySeats(companyId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const [companySnap, members] = await Promise.all([companyRef.get(), companyRef.collection('users').get()]);
  const plan = normalizeApiPlan(companySnap.data()?.plan);
  const limit = PLAN_USER_LIMITS[plan];
  const used = members.docs.filter((d) => memberOccupiesSeat(d.data()?.status)).length;
  return { plan, limit, used, available: Math.max(0, limit - used) };
}

/** Lanza 402 PLAN_USER_LIMIT si la empresa ya usa todos los cupos de su plan. */
export async function assertSeatAvailable(companyId: string) {
  const seats = await getCompanySeats(companyId);
  if (seats.used >= seats.limit) {
    throw new HttpError(
      `Tu plan permite ${seats.limit} usuario${seats.limit === 1 ? '' : 's'} y ya están en uso. Desactiva un usuario o sube de plan.`,
      402,
      'PLAN_USER_LIMIT'
    );
  }
  return seats;
}
