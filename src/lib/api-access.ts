import { isPlanExpired } from '@/lib/billing';
import { adminDb } from '@/lib/firebase-admin';
import { HttpError } from '@/lib/http-error';

export type ApiPlan = 'trial' | 'basic' | 'pro' | 'enterprise';
export type ApiRole = 'owner' | 'admin' | 'accountant' | 'contador';

const PLAN_RANK: Record<ApiPlan, number> = {
  trial: 0,
  basic: 1,
  pro: 2,
  enterprise: 3,
};

export function normalizeApiPlan(plan: unknown): ApiPlan {
  const value = String(plan || 'trial')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (['basic', 'basico'].includes(value)) return 'basic';
  if (['pro', 'profesional'].includes(value)) return 'pro';
  if (['enterprise', 'empresarial'].includes(value)) return 'enterprise';
  return 'trial';
}

export async function requireCompanyRole(
  companyId: string,
  uid: string,
  roles: ApiRole[],
  message: string
) {
  const memberSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  if (!memberSnap.exists) {
    throw new HttpError('No tienes acceso a esta empresa.', 403, 'NOT_MEMBER');
  }

  const role = String(memberSnap.data()?.role || '').toLowerCase();
  if (!roles.includes(role as ApiRole)) {
    throw new HttpError(message, 403, 'ROLE_FORBIDDEN');
  }

  return { role };
}

export async function requireCompanyPlan(
  companyId: string,
  minPlan: ApiPlan,
  moduleName: string,
  action: string
) {
  const companySnap = await adminDb.collection('companies').doc(companyId).get();
  if (!companySnap.exists) {
    throw new HttpError('La empresa no existe.', 404, 'COMPANY_NOT_FOUND');
  }

  const company = companySnap.data() || {};
  const status = String(company.status || 'active').toLowerCase();
  const subscriptionStatus = String(company.subscriptionStatus || 'active').toLowerCase();
  const plan = normalizeApiPlan(company.plan);

  if (status !== 'active') {
    throw new HttpError('La empresa activa esta suspendida o inactiva.', 403, 'COMPANY_INACTIVE');
  }

  if (!['active', 'trialing'].includes(subscriptionStatus)) {
    throw new HttpError(`La suscripcion actual no permite ${action}.`, 402, 'SUBSCRIPTION_INACTIVE');
  }

  // El vencimiento se valida en el servidor: antes solo lo hacía la pantalla, y las
  // APIs seguían funcionando con el plan vencido.
  if (isPlanExpired(company.planExpiresAt)) {
    throw Object.assign(
      new Error(`La vigencia del plan expiro. Renueva tu plan para ${action}.`),
      { status: 402, code: 'PLAN_EXPIRED' }
    );
  }

  if (PLAN_RANK[plan] < PLAN_RANK[minPlan]) {
    throw new HttpError(`${moduleName} requiere como minimo el plan ${minPlan === 'basic' ? 'Basico' : minPlan}.`, 402, 'PLAN_REQUIRED');
  }

  return { company, plan, subscriptionStatus };
}
