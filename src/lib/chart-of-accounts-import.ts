export type ChartAccountType =
  | 'ASSET'
  | 'LIABILITY'
  | 'EQUITY'
  | 'INCOME'
  | 'EXPENSE';

export type ParsedChartAccount = {
  code: string;
  name: string;
  type: ChartAccountType;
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

const TRUE_VALUES = new Set(['si', 'sí', 'yes', 'true', '1', 'activo', 'activa']);
const FALSE_VALUES = new Set(['no', 'false', '0', 'inactivo', 'inactiva']);

function normalizeText(value: unknown) {
  return String(value ?? '')
    .trim()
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

export function parseChartAccountRow(
  row: Record<string, unknown>,
  rowIndex: number
): { account?: ParsedChartAccount; error?: string } {
  const code = String(row.codigo ?? row.code ?? '').trim();
  const name = String(row.nombre ?? row.name ?? '').trim();
  const rawType = row.tipo ?? row.type ?? '';
  const type = normalizeAccountType(rawType);
  const parentId = String(row.codigo_padre ?? row.parentId ?? row.parent_id ?? '')
    .trim();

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

  return {
    account: {
      code,
      name,
      type,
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
