export type BillingPlan = 'trial' | 'basic' | 'pro' | 'enterprise';
export type BillingPaymentMethod = 'TRANSFERENCIA' | 'DEPOSITO';
export type ManualPaymentStatus =
  | 'PENDING_REVIEW'
  | 'OBSERVED'
  | 'APPROVED'
  | 'REJECTED';

export type AuthorizedBankAccount = {
  bank: string;
  accountNumber: string;
  beneficiary: string;
  accountType: string;
  isActive?: boolean;
};

export const BILLING_PLANS: Record<
  BillingPlan,
  {
    name: string;
    monthlyPrice: number;
    validityDays: number;
    description: string;
  }
> = {
  trial: {
    name: 'Trial',
    monthlyPrice: 0,
    validityDays: 14,
    description: 'Periodo de prueba para validar el sistema.',
  },
  basic: {
    name: 'Básico',
    monthlyPrice: 19.99,
    validityDays: 30,
    description: 'Operación contable base para pequeñas empresas.',
  },
  pro: {
    name: 'Profesional',
    monthlyPrice: 49.99,
    validityDays: 30,
    description: 'Operación avanzada con módulos tributarios y de producción.',
  },
  enterprise: {
    name: 'Empresarial',
    monthlyPrice: 99.99,
    validityDays: 30,
    description: 'Operación extendida con capacidad de crecimiento.',
  },
};

export const DEFAULT_AUTHORIZED_BANK_ACCOUNTS: AuthorizedBankAccount[] = [
  {
    bank: 'Banco Pichincha',
    accountNumber: '5858788500',
    beneficiary: 'ContabFlow',
    accountType: 'Ahorros',
    isActive: true,
  },
  {
    bank: 'Banco de Guayaquil',
    accountNumber: '0012831115',
    beneficiary: 'ContabFlow',
    accountType: 'Ahorros',
    isActive: true,
  },
  {
    bank: 'Produbanco',
    accountNumber: '4567812300',
    beneficiary: 'ContabFlow',
    accountType: 'Corriente',
    isActive: true,
  },
  {
    bank: 'Banco del Pacífico',
    accountNumber: '8745123001',
    beneficiary: 'ContabFlow',
    accountType: 'Corriente',
    isActive: true,
  },
  {
    bank: 'Banco Bolivariano',
    accountNumber: '3214509876',
    beneficiary: 'ContabFlow',
    accountType: 'Corriente',
    isActive: true,
  },
  {
    bank: 'Banco Internacional',
    accountNumber: '6547801234',
    beneficiary: 'ContabFlow',
    accountType: 'Corriente',
    isActive: true,
  },
] as const;

export const AUTHORIZED_BANK_ACCOUNTS = DEFAULT_AUTHORIZED_BANK_ACCOUNTS;

export function normalizeBillingPlan(plan?: string | null): BillingPlan {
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

export function isBillingPlan(plan?: string | null): plan is BillingPlan {
  return ['trial', 'basic', 'pro', 'enterprise'].includes(
    (plan ?? '').trim().toLowerCase()
  );
}

export function isBillingPaymentMethod(
  method?: string | null
): method is BillingPaymentMethod {
  return method === 'TRANSFERENCIA' || method === 'DEPOSITO';
}

export function getPlanValidityDays(plan: BillingPlan) {
  return BILLING_PLANS[plan].validityDays;
}

export function getPlanPrice(plan: BillingPlan) {
  return BILLING_PLANS[plan].monthlyPrice;
}

/**
 * Ventana de vigencia de un pago. Si el cliente renueva el MISMO plan antes de que
 * venza, los días se suman a la fecha de vencimiento actual: pagar antes no hace
 * perder días. Un cambio de plan empieza a contar desde hoy.
 * `periodStart` es el inicio del periodo pagado (lo usa la factura).
 */
export function computePlanWindow(
  plan: BillingPlan,
  activatedAt = new Date(),
  current?: { plan?: unknown; planExpiresAt?: unknown } | null
) {
  const validityDays = getPlanValidityDays(plan);
  const currentExpiry = current ? parsePlanExpiration(current.planExpiresAt) : null;
  const stacks =
    Boolean(currentExpiry) &&
    normalizeBillingPlan(String(current?.plan ?? '')) === plan &&
    currentExpiry!.getTime() > activatedAt.getTime();
  const periodStart = stacks ? new Date(currentExpiry!) : new Date(activatedAt);
  const expiresAt = new Date(periodStart);
  expiresAt.setDate(expiresAt.getDate() + validityDays);

  return {
    activatedAt,
    periodStart,
    expiresAt,
    validityDays,
  };
}

export function isUpgradePath(currentPlan: BillingPlan, requestedPlan: BillingPlan) {
  const order: BillingPlan[] = ['trial', 'basic', 'pro', 'enterprise'];
  return order.indexOf(requestedPlan) >= order.indexOf(currentPlan);
}

export function getAuthorizedBankAccount(
  bankName: string,
  bankAccounts: AuthorizedBankAccount[] = AUTHORIZED_BANK_ACCOUNTS
) {
  return bankAccounts.find(
    (item) => item.bank.toLowerCase() === bankName.trim().toLowerCase()
  );
}

export function parsePlanExpiration(value: unknown): Date | null {
  if (!value) return null;

  if (value instanceof Date) {
    return value;
  }

  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    const parsed = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

export function isPlanExpired(value: unknown) {
  const expiration = parsePlanExpiration(value);
  if (!expiration) return false;
  return expiration.getTime() < Date.now();
}

export function getRemainingPlanDays(value: unknown) {
  const expiration = parsePlanExpiration(value);
  if (!expiration) return null;

  const diff = expiration.getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function formatPlanDate(value: unknown, locale = 'es-EC') {
  const parsed = parsePlanExpiration(value);
  if (!parsed) return 'No definido';

  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(parsed);
}


/**
 * M-19: regla al bajar de plan. Si el equipo o las empresas superan el cupo
 * del plan destino, la bajada se bloquea hasta ajustar el excedente; nadie
 * pierde acceso de golpe ni quedan miembros fuera sin aviso.
 */
export function downgradeExcess(input: {
  planDestino: BillingPlan;
  usuariosActuales: number;
  limiteUsuariosDestino: number;
  empresasActuales: number;
  limiteEmpresasDestino: number | null;
}) {
  const usuariosExcedentes = Math.max(0, input.usuariosActuales - input.limiteUsuariosDestino);
  const empresasExcedentes =
    input.limiteEmpresasDestino === null
      ? 0
      : Math.max(0, input.empresasActuales - input.limiteEmpresasDestino);
  return {
    bloqueado: usuariosExcedentes > 0 || empresasExcedentes > 0,
    usuariosExcedentes,
    empresasExcedentes,
  };
}
