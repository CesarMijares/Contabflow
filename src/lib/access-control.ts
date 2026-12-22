import { isPlanExpired } from '@/lib/billing';

export type AppPlan = 'trial' | 'basic' | 'pro' | 'enterprise';
export type CompanyRole = 'owner' | 'admin' | 'accountant';
export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'inactive'
  | string
  | null
  | undefined;

type AccessContext = {
  role?: string | null;
  plan?: string | null;
  subscriptionStatus?: SubscriptionStatus;
  companyStatus?: string | null;
  planExpiresAt?: unknown;
};

type RouteRule = {
  prefix: string;
  minPlan: AppPlan;
  roles: CompanyRole[];
  label: string;
};

const PLAN_ORDER: Record<AppPlan, number> = {
  trial: 0,
  basic: 1,
  pro: 2,
  enterprise: 3,
};

const DEFAULT_RULE: RouteRule = {
  prefix: '/',
  minPlan: 'trial',
  roles: ['owner', 'admin', 'accountant'],
  label: 'Modulo',
};

const ROUTE_RULES: RouteRule[] = [
  { prefix: '/dashboard', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Resumen' },
  { prefix: '/notificaciones', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Notificaciones' },
  { prefix: '/estudio', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Mi estudio' },
  { prefix: '/ayuda', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Ayuda' },
  { prefix: '/soporte', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Soporte' },
  { prefix: '/accounts', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Plan de Cuentas' },
  { prefix: '/plan-de-cuentas', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Plan de Cuentas' },
  { prefix: '/saldos-iniciales', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Saldos iniciales' },
  { prefix: '/transactions', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Libro Diario' },
  { prefix: '/libro-diario', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Libro Diario' },
  { prefix: '/libro-mayor', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Libro Mayor' },
  { prefix: '/centros-costo', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Centros de costo' },
  { prefix: '/asientos', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Asientos' },
  { prefix: '/balance-comprobacion', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Balance de Comprobacion' },
  { prefix: '/activos-fijos', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Activos fijos' },
  { prefix: '/periodos', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Periodos' },
  { prefix: '/clientes', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Clientes' },
  { prefix: '/cuentas-por-cobrar', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Cuentas por Cobrar' },
  { prefix: '/proveedores', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Proveedores' },
  { prefix: '/compras', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Compras' },
  { prefix: '/comprobantes-recibidos', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Comprobantes recibidos' },
  { prefix: '/cuentas-por-pagar', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Cuentas por Pagar' },
  { prefix: '/inventario', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Inventario' },
  { prefix: '/configuracion-fiscal', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Configuracion Fiscal' },
  // El asistente tributario es parte de crear la empresa: abierto desde el plan de prueba (gana por ser el prefijo más largo).
  { prefix: '/configuracion-fiscal/asistente', minPlan: 'trial', roles: ['owner', 'admin', 'accountant'], label: 'Asistente tributario' },
  { prefix: '/facturacion', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Facturacion' },
  { prefix: '/facturacion-fisica', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'POS Ventas' },
  { prefix: '/notas-credito', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Notas de Credito' },
  { prefix: '/notas-debito', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Notas de Debito' },
  { prefix: '/retenciones', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Retenciones' },
  { prefix: '/guias-remision', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Guias de remision' },
  { prefix: '/liquidaciones-compra', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Liquidaciones de compra' },
  { prefix: '/cuentas-bancarias', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Cuentas bancarias' },
  { prefix: '/tesoreria', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Tesoreria' },
  { prefix: '/estados-financieros', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Estados Financieros' },
  { prefix: '/reports', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Reportes' },
  { prefix: '/reportes-detallados', minPlan: 'basic', roles: ['owner', 'admin', 'accountant'], label: 'Reportes' },
  { prefix: '/produccion', minPlan: 'pro', roles: ['owner', 'admin', 'accountant'], label: 'Produccion' },
  { prefix: '/conciliacion', minPlan: 'pro', roles: ['owner', 'admin', 'accountant'], label: 'Conciliacion Bancaria' },
  { prefix: '/tributos-sri', minPlan: 'pro', roles: ['owner', 'admin', 'accountant'], label: 'Modulos Tributarios' },
  { prefix: '/nomina', minPlan: 'pro', roles: ['owner', 'admin', 'accountant'], label: 'Nomina' },
  { prefix: '/conciliacion-tributaria', minPlan: 'pro', roles: ['owner', 'admin', 'accountant'], label: 'Conciliacion tributaria' },
  { prefix: '/auditoria', minPlan: 'pro', roles: ['owner', 'admin'], label: 'Auditoria' },
  { prefix: '/seguridad', minPlan: 'pro', roles: ['owner', 'admin'], label: 'Seguridad' },
  { prefix: '/usuarios-roles', minPlan: 'basic', roles: ['owner', 'admin'], label: 'Usuarios y Roles' },
  { prefix: '/empresas', minPlan: 'trial', roles: ['owner', 'admin'], label: 'Empresas' },
  { prefix: '/scanner-diagnostico', minPlan: 'trial', roles: ['owner', 'admin'], label: 'Scanner Local' },
  { prefix: '/settings', minPlan: 'trial', roles: ['owner', 'admin'], label: 'Configuracion General' },
  { prefix: '/pricing', minPlan: 'trial', roles: ['owner', 'admin'], label: 'Planes' },
  { prefix: '/mi-suscripcion', minPlan: 'trial', roles: ['owner', 'admin'], label: 'Mi suscripción' },
  { prefix: '/payment-success', minPlan: 'trial', roles: ['owner', 'admin'], label: 'Pago' },
];

export function normalizePlan(plan?: string | null): AppPlan {
  switch ((plan ?? '').trim().toLowerCase()) {
    case 'basic':
      return 'basic';
    case 'pro':
      return 'pro';
    case 'enterprise':
      return 'enterprise';
    default:
      return 'trial';
  }
}

export function normalizeRole(role?: string | null): CompanyRole | null {
  switch ((role ?? '').trim().toLowerCase()) {
    case 'owner':
      return 'owner';
    case 'admin':
      return 'admin';
    case 'accountant':
    case 'contador':
      return 'accountant';
    default:
      return null;
  }
}

export function isSubscriptionAllowed(plan: AppPlan, subscriptionStatus?: SubscriptionStatus) {
  if (plan === 'trial') return true;
  if (!subscriptionStatus) return true;
  return ['active', 'trialing'].includes(String(subscriptionStatus).toLowerCase());
}

export function getRouteRule(pathname: string): RouteRule {
  return (
    [...ROUTE_RULES]
      .sort((a, b) => b.prefix.length - a.prefix.length)
      .find((rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) ??
    DEFAULT_RULE
  );
}

/**
 * Rutas que deben seguir abiertas aunque el plan haya vencido o la suscripción
 * esté pausada: sin ellas el dueño no puede renovar ni pedir ayuda.
 */
export const RENEWAL_ROUTES = ['/pricing', '/payment-success', '/soporte', '/ayuda', '/estudio', '/mi-suscripcion'] as const;

export function isRenewalRoute(pathname: string) {
  return RENEWAL_ROUTES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function hasRequiredPlan(currentPlan: AppPlan, requiredPlan: AppPlan) {
  return PLAN_ORDER[currentPlan] >= PLAN_ORDER[requiredPlan];
}

export function evaluateAccess(pathname: string, context: AccessContext) {
  const rule = getRouteRule(pathname);
  const role = normalizeRole(context.role);
  const plan = normalizePlan(context.plan);
  const companyStatus = (context.companyStatus ?? 'active').toLowerCase();

  if (!role) {
    return {
      allowed: false,
      reason: 'Tu usuario no tiene un rol valido en la empresa activa.',
      rule,
      role,
      plan,
    };
  }

  if (companyStatus !== 'active') {
    return {
      allowed: false,
      reason: 'La empresa activa esta suspendida o inactiva.',
      rule,
      role,
      plan,
    };
  }

  const renewal = isRenewalRoute(pathname);

  if (!renewal && !isSubscriptionAllowed(plan, context.subscriptionStatus)) {
    return {
      allowed: false,
      reason: 'La suscripcion actual no permite operar este modulo.',
      rule,
      role,
      plan,
    };
  }

  if (!renewal && isPlanExpired(context.planExpiresAt)) {
    return {
      allowed: false,
      reason: 'La vigencia del plan expiro. Debes renovar antes de seguir operando.',
      rule,
      role,
      plan,
    };
  }

  if (!rule.roles.includes(role)) {
    return {
      allowed: false,
      reason: `Tu rol actual no permite usar ${rule.label}.`,
      rule,
      role,
      plan,
    };
  }

  if (!hasRequiredPlan(plan, rule.minPlan)) {
    return {
      allowed: false,
      reason: `${rule.label} requiere como minimo el plan ${formatPlanName(rule.minPlan)}.`,
      rule,
      role,
      plan,
    };
  }

  return {
    allowed: true,
    reason: null,
    rule,
    role,
    plan,
  };
}

export function formatPlanName(plan: AppPlan) {
  switch (plan) {
    case 'basic':
      return 'Basico';
    case 'pro':
      return 'Profesional';
    case 'enterprise':
      return 'Empresarial';
    default:
      return 'Prueba';
  }
}
