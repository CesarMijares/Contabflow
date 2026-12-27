import { isPlanExpired } from '@/lib/billing';
import {
  effectivePlanForModules,
  isModuleActive,
  moduleForRoute,
  normalizeCompanyRole,
  PLAN_RANK,
  type CompanyRoleId,
  type ModuleId,
  type ModuleOverrides,
  type PlanId,
} from '@/lib/plan-matrix';

export type AppPlan = PlanId;
export type CompanyRole = CompanyRoleId;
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
  /** Overrides de módulos de la empresa (companies/{id}.moduleOverrides). */
  moduleOverrides?: ModuleOverrides | null;
};

type RouteRule = {
  prefix: string;
  minPlan: AppPlan;
  roles: CompanyRole[];
  label: string;
  moduleId?: ModuleId;
};

const PLAN_ORDER = PLAN_RANK;

// Roles por tipo de ruta (matriz de planes):
// - OPERACION: dueño, admin, contador y auxiliar contable.
// - VENTA: además el vendedor (resumen, clientes, facturación, inventario).
const OPERACION: CompanyRole[] = ['owner', 'admin', 'accountant', 'auxiliar_contable'];
const VENTA: CompanyRole[] = ['owner', 'admin', 'accountant', 'auxiliar_contable', 'vendedor'];
const CONTABLE: CompanyRole[] = ['owner', 'admin', 'accountant'];
const ADMIN: CompanyRole[] = ['owner', 'admin'];

const DEFAULT_RULE: RouteRule = {
  prefix: '/',
  minPlan: 'trial',
  roles: OPERACION,
  label: 'Modulo',
};

const ROUTE_RULES: RouteRule[] = [
  { prefix: '/dashboard', minPlan: 'trial', roles: VENTA, label: 'Resumen' },
  { prefix: '/notificaciones', minPlan: 'trial', roles: VENTA, label: 'Notificaciones' },
  { prefix: '/estudio', minPlan: 'trial', roles: OPERACION, label: 'Mi estudio' },
  { prefix: '/invitaciones', minPlan: 'trial', roles: OPERACION, label: 'Invitaciones' },
  { prefix: '/ayuda', minPlan: 'trial', roles: VENTA, label: 'Ayuda' },
  { prefix: '/soporte', minPlan: 'trial', roles: VENTA, label: 'Soporte' },
  { prefix: '/accounts', minPlan: 'trial', roles: OPERACION, label: 'Plan de Cuentas' },
  { prefix: '/plan-de-cuentas', minPlan: 'trial', roles: OPERACION, label: 'Plan de Cuentas' },
  { prefix: '/saldos-iniciales', minPlan: 'trial', roles: OPERACION, label: 'Saldos iniciales' },
  { prefix: '/transactions', minPlan: 'trial', roles: OPERACION, label: 'Libro Diario' },
  { prefix: '/libro-diario', minPlan: 'trial', roles: OPERACION, label: 'Libro Diario' },
  { prefix: '/libro-mayor', minPlan: 'trial', roles: OPERACION, label: 'Libro Mayor' },
  { prefix: '/centros-costo', minPlan: 'basic', roles: OPERACION, label: 'Centros de costo' },
  { prefix: '/asientos', minPlan: 'trial', roles: OPERACION, label: 'Asientos' },
  { prefix: '/balance-comprobacion', minPlan: 'trial', roles: OPERACION, label: 'Balance de Comprobacion' },
  { prefix: '/activos-fijos', minPlan: 'basic', roles: OPERACION, label: 'Activos fijos' },
  { prefix: '/periodos', minPlan: 'trial', roles: OPERACION, label: 'Periodos' },
  { prefix: '/clientes', minPlan: 'basic', roles: VENTA, label: 'Clientes' },
  { prefix: '/cuentas-por-cobrar', minPlan: 'basic', roles: OPERACION, label: 'Cuentas por Cobrar' },
  { prefix: '/proveedores', minPlan: 'basic', roles: OPERACION, label: 'Proveedores' },
  { prefix: '/compras', minPlan: 'basic', roles: OPERACION, label: 'Compras' },
  { prefix: '/comprobantes-recibidos', minPlan: 'basic', roles: OPERACION, label: 'Comprobantes recibidos' },
  { prefix: '/cuentas-por-pagar', minPlan: 'basic', roles: OPERACION, label: 'Cuentas por Pagar' },
  { prefix: '/inventario', minPlan: 'basic', roles: VENTA, label: 'Inventario' },
  { prefix: '/configuracion-fiscal', minPlan: 'basic', roles: OPERACION, label: 'Configuracion Fiscal' },
  // El asistente tributario es parte de crear la empresa: abierto desde el plan de prueba (gana por ser el prefijo más largo).
  { prefix: '/configuracion-fiscal/asistente', minPlan: 'trial', roles: OPERACION, label: 'Asistente tributario' },
  { prefix: '/facturacion', minPlan: 'basic', roles: VENTA, label: 'Facturacion' },
  { prefix: '/facturacion-fisica', minPlan: 'basic', roles: VENTA, label: 'POS Ventas' },
  { prefix: '/ruta', minPlan: 'basic', roles: ['owner', 'admin', 'vendedor'], label: 'Ruta de ventas' },
  { prefix: '/notas-credito', minPlan: 'basic', roles: OPERACION, label: 'Notas de Credito' },
  { prefix: '/notas-debito', minPlan: 'basic', roles: OPERACION, label: 'Notas de Debito' },
  { prefix: '/retenciones', minPlan: 'basic', roles: OPERACION, label: 'Retenciones' },
  { prefix: '/guias-remision', minPlan: 'basic', roles: OPERACION, label: 'Guias de remision' },
  { prefix: '/liquidaciones-compra', minPlan: 'basic', roles: OPERACION, label: 'Liquidaciones de compra' },
  { prefix: '/cuentas-bancarias', minPlan: 'basic', roles: OPERACION, label: 'Cuentas bancarias' },
  { prefix: '/tesoreria', minPlan: 'basic', roles: OPERACION, label: 'Tesoreria' },
  { prefix: '/estados-financieros', minPlan: 'basic', roles: OPERACION, label: 'Estados Financieros' },
  { prefix: '/reports', minPlan: 'basic', roles: OPERACION, label: 'Reportes' },
  { prefix: '/reportes-detallados', minPlan: 'basic', roles: OPERACION, label: 'Reportes' },
  { prefix: '/produccion', minPlan: 'pro', roles: CONTABLE, label: 'Produccion' },
  { prefix: '/conciliacion', minPlan: 'pro', roles: CONTABLE, label: 'Conciliacion Bancaria' },
  { prefix: '/tributos-sri', minPlan: 'pro', roles: CONTABLE, label: 'Modulos Tributarios' },
  { prefix: '/nomina', minPlan: 'pro', roles: CONTABLE, label: 'Nomina' },
  { prefix: '/conciliacion-tributaria', minPlan: 'pro', roles: CONTABLE, label: 'Conciliacion tributaria' },
  { prefix: '/auditoria', minPlan: 'pro', roles: ADMIN, label: 'Auditoria' },
  { prefix: '/seguridad', minPlan: 'pro', roles: ADMIN, label: 'Seguridad' },
  { prefix: '/usuarios-roles', minPlan: 'basic', roles: ADMIN, label: 'Usuarios y Roles' },
  { prefix: '/empresas', minPlan: 'trial', roles: ADMIN, label: 'Empresas' },
  { prefix: '/scanner-diagnostico', minPlan: 'trial', roles: ADMIN, label: 'Scanner Local' },
  { prefix: '/settings', minPlan: 'trial', roles: ADMIN, label: 'Configuracion General' },
  { prefix: '/pricing', minPlan: 'trial', roles: ADMIN, label: 'Planes' },
  { prefix: '/mi-suscripcion', minPlan: 'trial', roles: ADMIN, label: 'Mi suscripción' },
  { prefix: '/payment-success', minPlan: 'trial', roles: ADMIN, label: 'Pago' },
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
  return normalizeCompanyRole(role);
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
  // P-01: la prueba vigente accede a los módulos como Profesional.
  return PLAN_ORDER[effectivePlanForModules(currentPlan)] >= PLAN_ORDER[requiredPlan];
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

  // Módulos activos por empresa: un override apagado bloquea la ruta aunque
  // el plan la incluya, y uno encendido (cortesía) la abre por encima del
  // plan. Las rutas de renovación nunca se bloquean por override.
  const moduleId = rule.moduleId ?? moduleForRoute(pathname);
  if (!renewal && moduleId && context.moduleOverrides) {
    if (!isModuleActive(plan, moduleId, context.moduleOverrides)) {
      const apagado = context.moduleOverrides[moduleId] === false;
      return {
        allowed: false,
        reason: apagado
          ? `${rule.label} está desactivado para esta empresa.`
          : `${rule.label} requiere como minimo el plan ${formatPlanName(rule.minPlan)}.`,
        rule,
        role,
        plan,
      };
    }
    return { allowed: true, reason: null, rule, role, plan };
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
