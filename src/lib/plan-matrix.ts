/**
 * Matriz única de planes de ContabFlow: planes, módulos y roles de empresa.
 *
 * Es la fuente de verdad del catálogo comercial aprobado por César
 * (matriz de planes, 2026-12-26). La app interna guarda una copia idéntica
 * en apps/admin/src/lib/plan-matrix.ts: no hay paquete compartido entre
 * ambas apps, así que todo cambio aquí debe copiarse allá (y viceversa).
 *
 * Reglas que implementa este catálogo:
 * - P-01: la prueba vigente accede a los módulos como Profesional, para
 *   que el cliente pruebe facturación y declaración en sus 14 días.
 *   Sus límites no cambian: 2 usuarios por empresa y 3 empresas propias.
 * - P-02: Empresarial tiene un módulo exclusivo, integraciones_api
 *   (por ahora solo catálogo y control de acceso; sin funcionalidad aún).
 * - Módulos activos por empresa: companies/{id}.moduleOverrides puede
 *   apagar un módulo incluido o encender uno por encima del plan
 *   (cortesía, solo desde la app interna).
 */

export type PlanId = 'trial' | 'basic' | 'pro' | 'enterprise';

export type ModuleId =
  | 'contabilidad_base'
  | 'asistente_tributario'
  | 'operacion_comercial'
  | 'tesoreria_reportes'
  | 'ruta_ventas'
  | 'tributos_sri'
  | 'nomina'
  | 'produccion'
  | 'conciliacion'
  | 'auditoria_seguridad'
  | 'integraciones_api';

export type CompanyRoleId = 'owner' | 'admin' | 'accountant' | 'auxiliar_contable' | 'vendedor';

export type ModuleOverrides = Partial<Record<ModuleId, boolean>>;

export const PLAN_RANK: Record<PlanId, number> = {
  trial: 0,
  basic: 1,
  pro: 2,
  enterprise: 3,
};

export type PlanCatalogEntry = {
  id: PlanId;
  label: string;
  monthlyPrice: number;
  validityDays: number;
  /** Usuarios por empresa, incluye dueño e invitaciones pendientes. */
  userLimit: number;
  /** Empresas propias del dueño; null = sin límite. */
  companyLimit: number | null;
  description: string;
};

export const PLAN_CATALOG: Record<PlanId, PlanCatalogEntry> = {
  trial: {
    id: 'trial',
    label: 'Prueba',
    monthlyPrice: 0,
    validityDays: 14,
    userLimit: 2,
    companyLimit: 3,
    description: 'Prueba de 14 días con acceso a módulos como Profesional.',
  },
  basic: {
    id: 'basic',
    label: 'Básico',
    monthlyPrice: 19.99,
    validityDays: 30,
    userLimit: 2,
    companyLimit: 3,
    description: 'Operación comercial completa para negocios pequeños.',
  },
  pro: {
    id: 'pro',
    label: 'Profesional',
    monthlyPrice: 49.99,
    validityDays: 30,
    userLimit: 5,
    companyLimit: null,
    description: 'Tributos SRI, nómina, producción y conciliación.',
  },
  enterprise: {
    id: 'enterprise',
    label: 'Empresarial',
    monthlyPrice: 99.99,
    validityDays: 30,
    userLimit: 15,
    companyLimit: null,
    description: 'Equipo amplio, integraciones/API y soporte prioritario.',
  },
};

export type ModuleCatalogEntry = {
  id: ModuleId;
  label: string;
  minPlan: PlanId;
  description: string;
  /** Prefijos de ruta de la app de clientes que pertenecen al módulo. */
  routes: string[];
};

export const MODULE_CATALOG: ModuleCatalogEntry[] = [
  {
    id: 'contabilidad_base',
    label: 'Contabilidad base',
    minPlan: 'trial',
    description: 'Resumen, plan de cuentas, saldos iniciales, libros, asientos, balances y periodos.',
    routes: [
      '/dashboard', '/notificaciones', '/estudio', '/ayuda', '/soporte',
      '/accounts', '/plan-de-cuentas', '/saldos-iniciales', '/transactions',
      '/libro-diario', '/libro-mayor', '/asientos', '/balance-comprobacion',
      '/periodos', '/empresas', '/scanner-diagnostico', '/settings',
      '/pricing', '/mi-suscripcion', '/payment-success',
    ],
  },
  {
    id: 'asistente_tributario',
    label: 'Asistente tributario',
    minPlan: 'trial',
    description: 'Las 5 preguntas de configuración de impuestos al crear la empresa.',
    routes: ['/configuracion-fiscal/asistente'],
  },
  {
    id: 'operacion_comercial',
    label: 'Operación comercial',
    minPlan: 'basic',
    description: 'Clientes, proveedores, compras, inventario, facturación SRI, POS, notas, retenciones y guías.',
    routes: [
      '/clientes', '/cuentas-por-cobrar', '/proveedores', '/compras',
      '/comprobantes-recibidos', '/cuentas-por-pagar', '/inventario',
      '/configuracion-fiscal', '/facturacion', '/facturacion-fisica',
      '/notas-credito', '/notas-debito', '/retenciones', '/guias-remision',
      '/liquidaciones-compra', '/usuarios-roles',
    ],
  },
  {
    id: 'tesoreria_reportes',
    label: 'Tesorería y reportes',
    minPlan: 'basic',
    description: 'Cuentas bancarias, tesorería, estados financieros, reportes, activos fijos y centros de costo.',
    routes: [
      '/centros-costo', '/activos-fijos', '/cuentas-bancarias', '/tesoreria',
      '/estados-financieros', '/reports', '/reportes-detallados',
    ],
  },
  {
    id: 'ruta_ventas',
    label: 'Ruta de ventas',
    minPlan: 'pro',
    description: 'App móvil de venta en ruta (Ruta Mayorista / restaurante). Incluido en Profesional; en Básico se activa como módulo adicional (+$20/mes) desde la app interna.',
    routes: ['/ruta'],
  },
  {
    id: 'tributos_sri',
    label: 'Tributos SRI',
    minPlan: 'pro',
    description: 'Formularios 104, 102 y 103, ATS y anticipo de impuesto a la renta.',
    routes: ['/tributos-sri'],
  },
  {
    id: 'nomina',
    label: 'Nómina',
    minPlan: 'pro',
    description: 'Roles de pago y obligaciones laborales.',
    routes: ['/nomina'],
  },
  {
    id: 'produccion',
    label: 'Producción',
    minPlan: 'pro',
    description: 'Órdenes de producción y costos.',
    routes: ['/produccion'],
  },
  {
    id: 'conciliacion',
    label: 'Conciliación',
    minPlan: 'pro',
    description: 'Conciliación bancaria y conciliación tributaria.',
    routes: ['/conciliacion', '/conciliacion-tributaria'],
  },
  {
    id: 'auditoria_seguridad',
    label: 'Auditoría y seguridad',
    minPlan: 'pro',
    description: 'Auditoría de la empresa y seguridad avanzada (solo dueño/admin).',
    routes: ['/auditoria', '/seguridad'],
  },
  {
    id: 'integraciones_api',
    label: 'Integraciones y API',
    minPlan: 'enterprise',
    description: 'Exclusivo Empresarial: integraciones y API para sistemas externos.',
    routes: [],
  },
];

export const MODULE_BY_ID: Record<ModuleId, ModuleCatalogEntry> = Object.fromEntries(
  MODULE_CATALOG.map((m) => [m.id, m])
) as Record<ModuleId, ModuleCatalogEntry>;

export type RoleCatalogEntry = {
  id: CompanyRoleId;
  label: string;
  description: string;
  /** Módulos que el rol puede usar (sujeto además al plan de la empresa). */
  modules: ModuleId[];
  /** Nunca se otorga por invitación ni por cambio de rol. */
  invitable: boolean;
};

export const ROLE_CATALOG: Record<CompanyRoleId, RoleCatalogEntry> = {
  owner: {
    id: 'owner',
    label: 'Dueño',
    description: 'Propietario de la empresa: todo, incluido plan, usuarios y seguridad.',
    modules: MODULE_CATALOG.map((m) => m.id),
    invitable: false,
  },
  admin: {
    id: 'admin',
    label: 'Administrador',
    description: 'Administra la empresa y sus usuarios, sin ser el dueño del plan.',
    modules: MODULE_CATALOG.map((m) => m.id),
    invitable: true,
  },
  accountant: {
    id: 'accountant',
    label: 'Contador',
    description: 'Contabilidad, operación comercial y tributos; sin usuarios, empresas ni seguridad.',
    modules: [
      'contabilidad_base', 'asistente_tributario', 'operacion_comercial',
      'tesoreria_reportes', 'tributos_sri', 'nomina', 'produccion', 'conciliacion',
    ],
    invitable: true,
  },
  auxiliar_contable: {
    id: 'auxiliar_contable',
    label: 'Auxiliar contable',
    description: 'Apoya la operación contable y comercial diaria; sin tributos, nómina ni administración.',
    modules: [
      'contabilidad_base', 'asistente_tributario', 'operacion_comercial', 'tesoreria_reportes',
    ],
    invitable: true,
  },
  vendedor: {
    id: 'vendedor',
    label: 'Vendedor',
    description: 'Vende: clientes, facturación/POS, inventario y ruta; sin contabilidad ni tributos.',
    modules: ['contabilidad_base', 'operacion_comercial', 'ruta_ventas'],
    invitable: true,
  },
};

export function normalizePlanId(plan: unknown): PlanId {
  const value = String(plan ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  if (['basic', 'basico'].includes(value)) return 'basic';
  if (['pro', 'profesional'].includes(value)) return 'pro';
  if (['enterprise', 'empresarial'].includes(value)) return 'enterprise';
  return 'trial';
}

export function normalizeCompanyRole(role: unknown): CompanyRoleId | null {
  switch (String(role ?? '').trim().toLowerCase()) {
    case 'owner':
    case 'propietario':
      return 'owner';
    case 'admin':
    case 'administrador':
      return 'admin';
    case 'accountant':
    case 'contador':
      return 'accountant';
    case 'auxiliar_contable':
    case 'auxiliar':
      return 'auxiliar_contable';
    case 'vendedor':
      return 'vendedor';
    default:
      return null;
  }
}

/**
 * Plan efectivo para acceso a módulos. P-01: la prueba vigente trabaja
 * como Profesional; el plan guardado sigue siendo 'trial' y sus límites
 * de usuarios/empresas no cambian.
 */
export function effectivePlanForModules(plan: PlanId): PlanId {
  return plan === 'trial' ? 'pro' : plan;
}

export function planCoversModule(plan: PlanId, moduleId: ModuleId): boolean {
  return PLAN_RANK[effectivePlanForModules(plan)] >= PLAN_RANK[MODULE_BY_ID[moduleId].minPlan];
}

export type ModuleState = 'incluido' | 'cortesia' | 'apagado' | 'no_incluido';

export function moduleState(
  plan: PlanId,
  moduleId: ModuleId,
  overrides?: ModuleOverrides | null
): ModuleState {
  const override = overrides?.[moduleId];
  if (override === false) return 'apagado';
  if (override === true) return planCoversModule(plan, moduleId) ? 'incluido' : 'cortesia';
  return planCoversModule(plan, moduleId) ? 'incluido' : 'no_incluido';
}

export function isModuleActive(
  plan: PlanId,
  moduleId: ModuleId,
  overrides?: ModuleOverrides | null
): boolean {
  const state = moduleState(plan, moduleId, overrides);
  return state === 'incluido' || state === 'cortesia';
}

/** Módulo al que pertenece una ruta (gana el prefijo más largo). */
export function moduleForRoute(pathname: string): ModuleId | null {
  let best: { moduleId: ModuleId; length: number } | null = null;
  for (const mod of MODULE_CATALOG) {
    for (const prefix of mod.routes) {
      if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
        if (!best || prefix.length > best.length) best = { moduleId: mod.id, length: prefix.length };
      }
    }
  }
  return best?.moduleId ?? null;
}

/** Limpia un objeto crudo de Firestore a overrides válidos del catálogo. */
export function sanitizeModuleOverrides(raw: unknown): ModuleOverrides {
  if (!raw || typeof raw !== 'object') return {};
  const out: ModuleOverrides = {};
  for (const mod of MODULE_CATALOG) {
    const value = (raw as Record<string, unknown>)[mod.id];
    if (typeof value === 'boolean') out[mod.id] = value;
  }
  return out;
}

/**
 * Equivalencia de roles para APIs que aún declaran listas antiguas
 * (owner/admin/accountant): el auxiliar actúa como contador en operación
 * contable/comercial, pero no en tributos, nómina, auditoría, seguridad ni
 * gestión de usuarios; el vendedor solo en ventas, clientes, inventario y cobros.
 */
const AUXILIAR_BLOCKED = /tribut|declar|n[oó]mina|auditor|seguridad|usuarios y roles|gestionar usuarios|reabr/i;
const VENDEDOR_ALLOWED = /factur|cliente|inventario|venta|producto|cobr|pos|ruta/i;

export function roleSatisfiesApiList(
  role: string,
  allowedRoles: readonly string[],
  actionMessage: string
): boolean {
  const normalizedRole = normalizeCompanyRole(role) ?? role;
  const allowed = allowedRoles.map((r) => normalizeCompanyRole(r) ?? r);
  if (allowed.includes(normalizedRole)) return true;
  const accountantAllowed = allowed.includes('accountant');
  if (!accountantAllowed) return false;
  if (normalizedRole === 'auxiliar_contable') return !AUXILIAR_BLOCKED.test(actionMessage);
  if (normalizedRole === 'vendedor') return VENDEDOR_ALLOWED.test(actionMessage);
  return false;
}
