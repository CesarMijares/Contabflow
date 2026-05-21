export type JournalLine = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle?: string;
};

export type JournalEntry = {
  id: string;
  date: string;
  description: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  ref?: { module?: string; operationId?: string };
  reference?: { module?: string; operationId?: string };
  totals?: { debe: number; haber: number };
  lineCount?: number;
  isBalanced?: boolean;
  validationErrors?: string[];
  draftLines?: JournalLine[];
};

export type AccountingTemplate = {
  id: string;
  name: string;
  description: string;
  lines: JournalLine[];
  lineCount: number;
  totals: { debe: number; haber: number };
  sourceEntryId?: string | null;
};

export type RecurringFrequency = 'BIWEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export type RecurringEntry = {
  id: string;
  name: string;
  description: string;
  frequency: RecurringFrequency;
  nextRunDate: string;
  isActive: boolean;
  lines: JournalLine[];
  lineCount: number;
  totals: { debe: number; haber: number };
};

export type Account = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

export type ClosedPeriod = {
  id: string;
};

export type InvoiceSource = {
  id: string;
  numero?: string;
  clienteNombre?: string;
  fechaEmision?: string;
  total?: number;
  estado?: string;
  estadoSRI?: string;
};

export type CreditNoteSource = {
  id: string;
  numero?: string;
  clienteNombre?: string;
  fecha?: { seconds?: number } | Date | string;
  total?: number;
  estado?: string;
};

export type ValidationIssue = {
  code:
    | 'UNBALANCED'
    | 'INACTIVE_ACCOUNT'
    | 'MISSING_ACCOUNT'
    | 'CLOSED_PERIOD'
    | 'MISSING_REFERENCE'
    | 'GROUP_ACCOUNT'
    | 'EMPTY_LINE'
    | 'FEW_LINES';
  label: string;
  detail: string;
  severity: 'error' | 'warning';
};

export type ValidatedDraft = {
  entry: JournalEntry;
  issues: ValidationIssue[];
};

export type AutomaticEntryStatus = 'pendiente' | 'contabilizado' | 'error';

export type AutomaticEntry = {
  id: string;
  module: 'facturacion' | 'notas-credito' | 'tesoreria' | 'inventario' | 'produccion';
  description: string;
  sourceLabel: string;
  date: string;
  total: number;
  status: AutomaticEntryStatus;
  linkedEntryId?: string | null;
};

export type TemplateSeed = {
  key: string;
  name: string;
  description: string;
  build: (accounts: Account[]) => { lines: JournalLine[]; missing: string[] };
};

export const recurrenceLabels: Record<RecurringFrequency, string> = {
  BIWEEKLY: 'Quincenal',
  MONTHLY: 'Mensual',
  QUARTERLY: 'Trimestral',
  YEARLY: 'Anual',
};

export const automaticModuleLabels: Record<AutomaticEntry['module'], string> = {
  facturacion: 'Facturación',
  'notas-credito': 'Notas de crédito',
  tesoreria: 'Tesorería',
  inventario: 'Inventario',
  produccion: 'Producción',
};

export const formatMoney = (value = 0) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(value);

export const formatShortDate = (value: string) =>
  new Intl.DateTimeFormat('es-EC', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`));

export const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const csvEscape = (value: string | number) => `"${String(value ?? '').replace(/"/g, '""')}"`;

export const findAccount = (
  accounts: Account[],
  options: {
    include: string[];
    exclude?: string[];
    types?: string[];
    allowGroup?: boolean;
  }
) => {
  const include = options.include.map(normalize);
  const exclude = (options.exclude ?? []).map(normalize);

  return (
    accounts.find((account) => {
      const haystack = normalize(`${account.code} ${account.name} ${account.type}`);
      const includesAll = include.every((term) => haystack.includes(term));
      const excludesAny = exclude.some((term) => haystack.includes(term));
      const validType = !options.types || options.types.includes(account.type);
      const validLeaf = options.allowGroup ? true : account.acceptsEntries !== false;
      return includesAll && !excludesAny && validType && account.isActive && validLeaf;
    }) ?? null
  );
};

export const makeLine = (account: Account | null, detail: string, side: 'debe' | 'haber'): JournalLine => ({
  accountId: account?.id ?? '',
  accountCode: account?.code ?? '',
  accountName: account?.name ?? '',
  debe: side === 'debe' ? 0 : 0,
  haber: side === 'haber' ? 0 : 0,
  detalle: detail,
});

export const templateSeeds: TemplateSeed[] = [
  {
    key: 'nomina',
    name: 'Nómina',
    description: 'Sueldos, aportes y pago neto al personal.',
    build: (accounts) => {
      const expense = findAccount(accounts, {
        include: ['sueldo'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['nomina'], types: ['EXPENSE'] });
      const payable = findAccount(accounts, {
        include: ['sueldos', 'pagar'],
        types: ['LIABILITY'],
      });
      const bank = findAccount(accounts, {
        include: ['banco'],
        types: ['ASSET'],
      }) ?? findAccount(accounts, { include: ['caja'], types: ['ASSET'] });

      const missing = [
        !expense && 'Gasto de nómina o sueldos',
        !payable && 'Sueldos por pagar',
        !bank && 'Bancos o caja',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(expense, 'Gasto de nómina del período', 'debe'),
          makeLine(payable, 'Obligación con el personal', 'haber'),
          makeLine(bank, 'Pago neto de nómina', 'haber'),
        ],
      };
    },
  },
  {
    key: 'depreciacion',
    name: 'Depreciación',
    description: 'Reconocimiento mensual del desgaste de activos fijos.',
    build: (accounts) => {
      const expense = findAccount(accounts, {
        include: ['depreciacion'],
        types: ['EXPENSE'],
      });
      const accumulated = findAccount(accounts, {
        include: ['depreciacion', 'acumulada'],
        types: ['ASSET'],
        allowGroup: true,
      });

      const missing = [
        !expense && 'Gasto por depreciación',
        !accumulated && 'Depreciación acumulada',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(expense, 'Depreciación del período', 'debe'),
          makeLine(accumulated, 'Depreciación acumulada del activo', 'haber'),
        ],
      };
    },
  },
  {
    key: 'provisiones',
    name: 'Provisiones',
    description: 'Registro de provisiones laborales o generales.',
    build: (accounts) => {
      const expense = findAccount(accounts, {
        include: ['provision'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['gasto'], types: ['EXPENSE'] });
      const liability = findAccount(accounts, {
        include: ['provision', 'pagar'],
        types: ['LIABILITY'],
      }) ?? findAccount(accounts, { include: ['provision'], types: ['LIABILITY'] });

      const missing = [
        !expense && 'Gasto de provisión',
        !liability && 'Provisión por pagar',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(expense, 'Constitución de provisión', 'debe'),
          makeLine(liability, 'Pasivo por provisión', 'haber'),
        ],
      };
    },
  },
  {
    key: 'cierre-mensual',
    name: 'Cierre mensual',
    description: 'Cierre de ingresos y gastos contra resultado del ejercicio.',
    build: (accounts) => {
      const income = findAccount(accounts, {
        include: ['ingreso'],
        types: ['INCOME'],
        allowGroup: true,
      });
      const expense = findAccount(accounts, {
        include: ['gasto'],
        types: ['EXPENSE'],
        allowGroup: true,
      });
      const result = findAccount(accounts, {
        include: ['resultado'],
        types: ['EQUITY'],
      }) ?? findAccount(accounts, { include: ['utilidad'], types: ['EQUITY'] });

      const missing = [
        !income && 'Cuenta de ingresos',
        !expense && 'Cuenta de gastos',
        !result && 'Resultado del ejercicio o utilidades',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(income, 'Cierre de ingresos del mes', 'debe'),
          makeLine(expense, 'Cierre de gastos del mes', 'haber'),
          makeLine(result, 'Resultado del ejercicio', 'haber'),
        ],
      };
    },
  },
  {
    key: 'apertura-ejercicio',
    name: 'Apertura de ejercicio',
    description: 'Saldos iniciales de apertura del nuevo período fiscal.',
    build: (accounts) => {
      const cash = findAccount(accounts, { include: ['caja'], types: ['ASSET'] })
        ?? findAccount(accounts, { include: ['banco'], types: ['ASSET'] });
      const receivable = findAccount(accounts, {
        include: ['cobrar'],
        types: ['ASSET'],
      });
      const equity = findAccount(accounts, {
        include: ['capital'],
        types: ['EQUITY'],
      }) ?? findAccount(accounts, { include: ['patrimonio'], types: ['EQUITY'] });

      const missing = [
        !cash && 'Caja o bancos',
        !receivable && 'Cuentas por cobrar',
        !equity && 'Capital o patrimonio',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(cash, 'Saldo inicial de caja o bancos', 'debe'),
          makeLine(receivable, 'Saldo inicial de cuentas por cobrar', 'debe'),
          makeLine(equity, 'Contrapartida de apertura', 'haber'),
        ],
      };
    },
  },
  {
    key: 'ajustes-inventario',
    name: 'Ajustes de inventario',
    description: 'Regularización por diferencia de inventario o costo.',
    build: (accounts) => {
      const inventory = findAccount(accounts, {
        include: ['inventario'],
        types: ['ASSET'],
      });
      const cost = findAccount(accounts, {
        include: ['costo', 'venta'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['ajuste', 'inventario'], types: ['EXPENSE'] });

      const missing = [
        !inventory && 'Inventario',
        !cost && 'Costo de ventas o ajuste de inventario',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(cost, 'Ajuste por consumo o merma', 'debe'),
          makeLine(inventory, 'Salida de inventario', 'haber'),
        ],
      };
    },
  },
  {
    key: 'impuestos',
    name: 'Impuestos',
    description: 'Pago o provisión de IVA, retenciones u otros impuestos.',
    build: (accounts) => {
      const taxExpense = findAccount(accounts, {
        include: ['impuesto'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['tribut'], types: ['EXPENSE'] });
      const taxPayable = findAccount(accounts, {
        include: ['iva', 'pagar'],
        types: ['LIABILITY'],
      }) ?? findAccount(accounts, { include: ['impuesto', 'pagar'], types: ['LIABILITY'] });
      const bank = findAccount(accounts, {
        include: ['banco'],
        types: ['ASSET'],
      }) ?? findAccount(accounts, { include: ['caja'], types: ['ASSET'] });

      const missing = [
        !taxExpense && 'Gasto o cuenta de impuestos',
        !taxPayable && 'IVA o impuesto por pagar',
        !bank && 'Bancos o caja',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(taxExpense, 'Reconocimiento del impuesto', 'debe'),
          makeLine(taxPayable, 'Obligación tributaria', 'haber'),
          makeLine(bank, 'Pago del impuesto', 'haber'),
        ],
      };
    },
  },
];

export const buildDraftIssues = (
  entry: JournalEntry,
  accountsMap: Map<string, Account>,
  closedPeriods: Set<string>
): ValidationIssue[] => {
  const issues: ValidationIssue[] = [];
  const lines = entry.draftLines ?? [];
  const reference = entry.ref ?? entry.reference;

  if ((entry.lineCount ?? lines.length) < 2) {
    issues.push({
      code: 'FEW_LINES',
      label: 'Partidas insuficientes',
      detail: 'El borrador debe tener al menos dos partidas.',
      severity: 'error',
    });
  }

  const totalDebe = Number(entry.totals?.debe ?? 0);
  const totalHaber = Number(entry.totals?.haber ?? 0);
  if (!entry.isBalanced || Math.abs(totalDebe - totalHaber) > 0.001) {
    issues.push({
      code: 'UNBALANCED',
      label: 'Asiento descuadrado',
      detail: `Debe ${formatMoney(totalDebe)} vs Haber ${formatMoney(totalHaber)}.`,
      severity: 'error',
    });
  }

  if (!reference?.module || !reference?.operationId) {
    issues.push({
      code: 'MISSING_REFERENCE',
      label: 'Referencia faltante',
      detail: 'El borrador no tiene módulo ni identificador de operación de referencia.',
      severity: 'warning',
    });
  }

  if (entry.date && closedPeriods.has(entry.date.slice(0, 7))) {
    issues.push({
      code: 'CLOSED_PERIOD',
      label: 'Período cerrado',
      detail: `El período ${entry.date.slice(0, 7)} está marcado como cerrado.`,
      severity: 'error',
    });
  }

  lines.forEach((line, index) => {
    if (!line.accountId) {
      issues.push({
        code: 'EMPTY_LINE',
        label: 'Cuenta faltante',
        detail: `La línea ${index + 1} no tiene cuenta contable seleccionada.`,
        severity: 'error',
      });
      return;
    }

    const account = accountsMap.get(line.accountId);
    if (!account) {
      issues.push({
        code: 'MISSING_ACCOUNT',
        label: 'Cuenta inexistente',
        detail: `La línea ${index + 1} referencia una cuenta que ya no existe en el plan de cuentas.`,
        severity: 'error',
      });
      return;
    }

    if (account.isActive === false) {
      issues.push({
        code: 'INACTIVE_ACCOUNT',
        label: 'Cuenta inactiva',
        detail: `La cuenta ${account.code} ${account.name} está inactiva.`,
        severity: 'error',
      });
    }

    if (account.acceptsEntries === false) {
      issues.push({
        code: 'GROUP_ACCOUNT',
        label: 'Cuenta de grupo',
        detail: `La cuenta ${account.code} ${account.name} no acepta movimientos.`,
        severity: 'error',
      });
    }
  });

  for (const message of entry.validationErrors ?? []) {
    if (!issues.some((issue) => issue.detail === message)) {
      issues.push({
        code: 'UNBALANCED',
        label: 'Validación registrada',
        detail: message,
        severity: 'error',
      });
    }
  }

  return issues;
};

export const downloadCsv = (filename: string, rows: string[][]) => {
  const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};



