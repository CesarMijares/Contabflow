/** Lógica pura de Fase 2 (panel y billing). Precios/ventanas espejo de src/lib/billing.ts de la app principal. */
import { clean, type CompanyRow } from './fase1';

export const PLAN_PRICES: Record<string, number> = { trial: 0, basic: 19.99, pro: 49.99, enterprise: 99.99 };
export const PLAN_VALIDITY_DAYS: Record<string, number> = { trial: 14, basic: 30, pro: 30, enterprise: 30 };
export const PLANS = ['trial', 'basic', 'pro', 'enterprise'] as const;
export type Plan = (typeof PLANS)[number];
export const isPlan = (v: unknown): v is Plan => (PLANS as readonly string[]).includes(clean(v).toLowerCase());
export const normalizePlan = (v: unknown): Plan => (isPlan(v) ? (clean(v).toLowerCase() as Plan) : 'trial');

export type BillingCompany = CompanyRow & {
  billingSource: string; planActivatedAt: string | null; courtesyUntil: string | null;
  lastPaymentAt: string | null; lastPaymentAmount: number | null; lastPaymentSource: string;
};

const DAY = 86400000;
export const daysUntil = (iso: string | null, now = new Date()) => (iso ? Math.ceil((new Date(iso).getTime() - now.getTime()) / DAY) : null);
export const isExpired = (c: { planExpiresAt: string | null }, now = new Date()) => Boolean(c.planExpiresAt && new Date(c.planExpiresAt).getTime() < now.getTime());
export const isCourtesy = (c: { courtesyUntil: string | null }, now = new Date()) => Boolean(c.courtesyUntil && new Date(c.courtesyUntil).getTime() > now.getTime());

/** Plan pago vigente que suma al MRR: activo, no vencido, no prueba, no cortesía. */
export function countsForMrr(c: BillingCompany, now = new Date()) {
  return c.plan !== 'trial' && PLAN_PRICES[c.plan] > 0 && c.subscriptionStatus === 'active' && !isExpired(c, now) && !c.isTestAccount && !isCourtesy(c, now);
}
export function computeMrr(companies: BillingCompany[], now = new Date()) {
  const byPlan: Record<string, { count: number; amount: number }> = {};
  let total = 0;
  for (const c of companies) if (countsForMrr(c, now)) {
    byPlan[c.plan] = byPlan[c.plan] || { count: 0, amount: 0 };
    byPlan[c.plan].count += 1; byPlan[c.plan].amount += PLAN_PRICES[c.plan]; total += PLAN_PRICES[c.plan];
  }
  return { total: Math.round(total * 100) / 100, byPlan, payingCompanies: Object.values(byPlan).reduce((a, b) => a + b.count, 0) };
}
export const trialsExpiring = (cs: BillingCompany[], days = 7, now = new Date()) =>
  cs.filter((c) => c.plan === 'trial' && !c.isTestAccount && c.planExpiresAt && daysUntil(c.planExpiresAt, now)! >= 0 && daysUntil(c.planExpiresAt, now)! <= days)
    .sort((a, b) => String(a.planExpiresAt).localeCompare(String(b.planExpiresAt)));
export const overdueCompanies = (cs: BillingCompany[], now = new Date()) =>
  cs.filter((c) => !c.isTestAccount && (['past_due', 'unpaid'].includes(c.subscriptionStatus) || (c.plan !== 'trial' && isExpired(c, now) && c.subscriptionStatus !== 'canceled')));
export const planCounts = (cs: BillingCompany[]) => Object.fromEntries(PLANS.map((p) => [p, cs.filter((c) => c.plan === p && !c.isTestAccount).length]));
export const recentSignups = (cs: BillingCompany[], limit = 8) =>
  [...cs].filter((c) => c.createdAt).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, limit);

const norm = (v: unknown) => clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function filterBilling(cs: BillingCompany[], f: { plan?: string; status?: string; q?: string }, now = new Date()) {
  const q = norm(f.q);
  return cs.filter((c) =>
    (!f.plan || c.plan === f.plan) &&
    (!f.status || (f.status === 'overdue' ? overdueCompanies([c], now).length > 0 : c.subscriptionStatus === f.status)) &&
    (!q || [c.name, c.legalName, c.ruc, c.ownerEmail].some((x) => norm(x).includes(q))));
}

/** Ventana de plan espejo de computePlanWindow: mismo plan vigente suma días; cambio cuenta desde hoy. */
export function planWindow(plan: Plan, current: { plan?: string; planExpiresAt?: string | null }, now = new Date()) {
  const validity = PLAN_VALIDITY_DAYS[plan];
  const curExp = current.planExpiresAt ? new Date(current.planExpiresAt) : null;
  const stacks = Boolean(curExp && normalizePlan(current.plan) === plan && curExp.getTime() > now.getTime());
  const start = stacks ? curExp! : now;
  return { expiresAt: new Date(start.getTime() + validity * DAY), validityDays: validity, stacked: stacks };
}
export const extendedExpiry = (current: string | null, days: number, now = new Date()) => {
  const base = current && new Date(current).getTime() > now.getTime() ? new Date(current) : now;
  return new Date(base.getTime() + days * DAY);
};

export const BILLING_ACTIONS = ['change_plan', 'extend_trial', 'courtesy', 'refund'] as const;
export type BillingAction = (typeof BILLING_ACTIONS)[number];
export const ACTION_LABELS: Record<BillingAction, string> = {
  change_plan: 'Cambio de plan', extend_trial: 'Extensión de prueba', courtesy: 'Cortesía', refund: 'Reembolso registrado',
};

/** Validación de servidor: ninguna acción de billing se guarda sin motivo. */
export function validateBillingAction(input: Record<string, unknown>): { ok: true; action: BillingAction; plan: Plan; days: number; amount: number; reason: string } | { ok: false; error: string } {
  const action = clean(input.action) as BillingAction;
  if (!(BILLING_ACTIONS as readonly string[]).includes(action)) return { ok: false, error: 'Acción de billing no soportada.' };
  const reason = clean(input.reason).slice(0, 1000);
  if (reason.length < 8) return { ok: false, error: 'El motivo es obligatorio (mínimo 8 caracteres): ningún cambio de plan ni reembolso se guarda sin motivo.' };
  const plan = normalizePlan(input.plan);
  if ((action === 'change_plan' || action === 'courtesy') && !isPlan(input.plan)) return { ok: false, error: 'Plan inválido.' };
  if (action === 'courtesy' && plan === 'trial') return { ok: false, error: 'La cortesía debe ser un plan pago (Básico, Profesional o Empresarial).' };
  const days = Math.floor(Number(input.days || 0));
  if ((action === 'extend_trial' || action === 'courtesy') && (days < 1 || days > 90)) return { ok: false, error: 'Los días deben estar entre 1 y 90.' };
  const amount = Number(input.amount || 0);
  if (action === 'refund' && (!(amount > 0) || amount > 10000)) return { ok: false, error: 'El monto del reembolso debe ser mayor a 0 y hasta 10000.' };
  return { ok: true, action, plan, days, amount: Math.round(amount * 100) / 100, reason };
}
export const money = (n: number) => `$${n.toFixed(2)}`;
