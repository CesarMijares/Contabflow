export type ChartAccountType =
  | 'ASSET'
  | 'LIABILITY'
  | 'EQUITY'
  | 'INCOME'
  | 'EXPENSE';

export type ChartAccountNature = 'DEBIT' | 'CREDIT';

export type FinancialStatementGroup =
  | 'CURRENT_ASSET'
  | 'NON_CURRENT_ASSET'
  | 'CURRENT_LIABILITY'
  | 'NON_CURRENT_LIABILITY'
  | 'EQUITY'
  | 'INCOME'
  | 'EXPENSE';

export type ParsedChartAccount = {
  code: string;
  name: string;
  type: ChartAccountType;
  nature: ChartAccountNature;
  financialGroup: FinancialStatementGroup;
  parentId: string | null;
  isActive: boolean;
  acceptsEntries: boolean;
  description: string | null;
};

const TYPE_ALIASES: Record<string, ChartAccountType> = {
  activo: 'ASSET',
  asset: 'ASSET',
  assets: 'ASSET',
  pasivo: 'LIABILITY',
  liability: 'LIABILITY',
  liabilities: 'LIABILITY',
  patrimonio: 'EQUITY',
  equity: 'EQUITY',
  ingreso: 'INCOME',
  ingresos: 'INCOME',
  income: 'INCOME',
  revenue: 'INCOME',
  gasto: 'EXPENSE',
  gastos: 'EXPENSE',
  expense: 'EXPENSE',
  expenses: 'EXPENSE',
};

const NATURE_ALIASES: Record<string, ChartAccountNature> = {
  deudora: 'DEBIT',
  debito: 'DEBIT',
  débito: 'DEBIT',
  debit: 'DEBIT',
  debe: 'DEBIT',
  acreedora: 'CREDIT',
  credito: 'CREDIT',
  crédito: 'CREDIT',
  credit: 'CREDIT',
  haber: 'CREDIT',
};

const FINANCIAL_GROUP_ALIASES: Record<string, FinancialStatementGroup> = {
  activocorriente: 'CURRENT_ASSET',
  activocorrienta: 'CURRENT_ASSET',
  currentasset: 'CURRENT_ASSET',
  assetcurrent: 'CURRENT_ASSET',
  nocorrienteactivo: 'NON_CURRENT_ASSET',
  activonocorriente: 'NON_CURRENT_ASSET',
  noncurrentasset: 'NON_CURRENT_ASSET',
  pasivocorriente: 'CURRENT_LIABILITY',
  currentliability: 'CURRENT_LIABILITY',
  pasivonocorriente: 'NON_CURRENT_LIABILITY',
  noncurrentliability: 'NON_CURRENT_LIABILITY',
  patrimonio: 'EQUITY',
  equity: 'EQUITY',
  ingreso: 'INCOME',
  ingresos: 'INCOME',
  income: 'INCOME',
  revenue: 'INCOME',
  gasto: 'EXPENSE',
  gastos: 'EXPENSE',
  expense: 'EXPENSE',
  expenses: 'EXPENSE',
};

const TRUE_VALUES = new Set(['si', 'sí', 'yes', 'true', '1', 'activo', 'activa']);
const FALSE_VALUES = new Set(['no', 'false', '0', 'inactivo', 'inactiva']);

function normalizeText(value: unknown) {
  return String(value ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function parseBooleanLike(value: unknown, defaultValue: boolean) {
  const normalized = normalizeText(value);
  if (!normalized) return defaultValue;
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;
  return defaultValue;
}

export function normalizeAccountType(rawType: unknown) {
  const normalized = normalizeText(rawType);
  return TYPE_ALIASES[normalized] ?? null;
}

export function getDefaultAccountNature(type: ChartAccountType): ChartAccountNature {
  switch (type) {
    case 'ASSET':
    case 'EXPENSE':
      return 'DEBIT';
    case 'LIABILITY':
    case 'EQUITY':
    case 'INCOME':
      return 'CREDIT';
    default:
      return 'DEBIT';
  }
}

export function getDefaultFinancialGroup(type: ChartAccountType): FinancialStatementGroup {
  switch (type) {
    case 'ASSET':
      return 'CURRENT_ASSET';
    case 'LIABILITY':
      return 'CURRENT_LIABILITY';
    case 'EQUITY':
      return 'EQUITY';
    case 'INCOME':
      return 'INCOME';
    case 'EXPENSE':
      return 'EXPENSE';
    default:
      return 'CURRENT_ASSET';
  }
}

export function normalizeAccountNature(
  rawNature: unknown,
  type?: ChartAccountType
): ChartAccountNature | null {
  const normalized = normalizeText(rawNature);

  if (!normalized) {
    return type ? getDefaultAccountNature(type) : null;
  }

  return NATURE_ALIASES[normalized] ?? (type ? getDefaultAccountNature(type) : null);
}

export function normalizeFinancialGroup(
  rawGroup: unknown,
  type?: ChartAccountType
): FinancialStatementGroup | null {
  const normalized = normalizeText(rawGroup).replace(/[\s_-]+/g, '');

  if (!normalized) {
    return type ? getDefaultFinancialGroup(type) : null;
  }

  return FINANCIAL_GROUP_ALIASES[normalized] ?? (type ? getDefaultFinancialGroup(type) : null);
}

export function getEffectiveAccountNature(account: {
  nature?: ChartAccountNature | null;
  type: ChartAccountType;
}) {
  return account.nature ?? getDefaultAccountNature(account.type);
}

export function getEffectiveFinancialGroup(account: {
  financialGroup?: FinancialStatementGroup | null;
  type: ChartAccountType;
}) {
  return account.financialGroup ?? getDefaultFinancialGroup(account.type);
}

export function parseChartAccountRow(
  row: Record<string, unknown>,
  rowIndex: number
): { account?: ParsedChartAccount; error?: string } {
  const code = String(row.codigo ?? row.code ?? '').trim();
  const name = String(row.nombre ?? row.name ?? '').trim();
  const rawType = row.tipo ?? row.type ?? '';
  const type = normalizeAccountType(rawType);
  const parentId = String(row.codigo_padre ?? row.parentId ?? row.parent_id ?? '').trim();

  if (!code) {
    return { error: `Fila ${rowIndex}: falta el código.` };
  }

  if (!name) {
    return { error: `Fila ${rowIndex}: falta el nombre para la cuenta ${code}.` };
  }

  if (!type) {
    return {
      error: `Fila ${rowIndex}: el tipo "${String(rawType)}" no es válido para la cuenta ${code}.`,
    };
  }

  const nature = normalizeAccountNature(
    row.naturaleza ?? row.nature ?? row.naturaleza_cuenta,
    type
  );

  if (!nature) {
    return {
      error: `Fila ${rowIndex}: la naturaleza no es válida para la cuenta ${code}.`,
    };
  }

  const financialGroup = normalizeFinancialGroup(
    row.grupo_estado_financiero ??
      row.financial_group ??
      row.clasificacion_financiera ??
      row.financialGroup,
    type
  );

  if (!financialGroup) {
    return {
      error: `Fila ${rowIndex}: la clasificación financiera no es válida para la cuenta ${code}.`,
    };
  }

  return {
    account: {
      code,
      name,
      type,
      nature,
      financialGroup,
      parentId: parentId || null,
      isActive: parseBooleanLike(row.activa ?? row.estado ?? row.isActive, true),
      acceptsEntries: parseBooleanLike(
        row.acepta_movimientos ?? row.detalle ?? row.acceptsEntries,
        true
      ),
      description: String(row.descripcion ?? row.description ?? '').trim() || null,
    },
  };
}
