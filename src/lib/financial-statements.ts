import { format, startOfYear } from 'date-fns';
import {
  getDefaultAccountNature,
  type ChartAccountNature,
  type ChartAccountType,
  type FinancialStatementGroup,
} from '@/lib/chart-of-accounts-import';
import { closedResult, closingEntryIds, countsInBooks } from '@/lib/fiscal-year-close';

/**
 * Cálculo de Balance General y Estado de Resultados (sin acceso a la base de datos,
 * para poder probarlo).
 */

export type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
  type: ChartAccountType;
  nature?: ChartAccountNature | null;
  financialGroup?: FinancialStatementGroup | null;
  parentId?: string | null;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

export type JournalEntry = {
  id: string;
  date?: string;
  status?: string;
  reference?: { module?: string; operationId?: string } | null;
};

export type JournalLine = {
  id: string;
  entryId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
};

export type BalanceRow = {
  code: string;
  name: string;
  amount: number;
};

const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const isCurrentAsset = (account: FirestoreAccount, hierarchyText: string) => {
  const code = account.code || '';
  return (
    hierarchyText.includes('corriente') ||
    hierarchyText.includes('caja') ||
    hierarchyText.includes('banco') ||
    hierarchyText.includes('cuentas por cobrar') ||
    hierarchyText.includes('clientes') ||
    hierarchyText.includes('inventario') ||
    hierarchyText.includes('iva') ||
    hierarchyText.includes('credito tributario') ||
    code.startsWith('1')
  );
};

const isCurrentLiability = (account: FirestoreAccount, hierarchyText: string) => {
  const code = account.code || '';
  return (
    hierarchyText.includes('corriente') ||
    hierarchyText.includes('cuentas por pagar') ||
    hierarchyText.includes('proveedores') ||
    hierarchyText.includes('retencion') ||
    hierarchyText.includes('iva') ||
    hierarchyText.includes('impuesto') ||
    code.startsWith('2')
  );
};

function classifyBalanceGroup(account: FirestoreAccount, hierarchyText: string) {
  const explicitGroup = account.financialGroup ?? null;

  if (explicitGroup === 'CURRENT_ASSET') return 'currentAsset';
  if (explicitGroup === 'NON_CURRENT_ASSET') return 'nonCurrentAsset';
  if (explicitGroup === 'CURRENT_LIABILITY') return 'currentLiability';
  if (explicitGroup === 'NON_CURRENT_LIABILITY') return 'nonCurrentLiability';
  if (explicitGroup === 'EQUITY') return 'equity';

  switch (account.type) {
    case 'ASSET':
      return isCurrentAsset(account, hierarchyText) ? 'currentAsset' : 'nonCurrentAsset';
    case 'LIABILITY':
      return isCurrentLiability(account, hierarchyText) ? 'currentLiability' : 'nonCurrentLiability';
    case 'EQUITY':
      return 'equity';
    default:
      return null;
  }
}

function sumByAccountNature(account: FirestoreAccount, lines: JournalLine[]) {
  const nature = account.nature ?? getDefaultAccountNature(account.type);
  const debe = lines.reduce((sum, line) => sum + numberValue(line.debe), 0);
  const haber = lines.reduce((sum, line) => sum + numberValue(line.haber), 0);
  return nature === 'DEBIT' ? debe - haber : haber - debe;
}

function buildHierarchyText(account: FirestoreAccount, accountMap: Map<string, FirestoreAccount>) {
  const parts: string[] = [account.name];
  let cursor = account.parentId ? accountMap.get(account.parentId) ?? null : null;
  let depth = 0;

  while (cursor && depth < 6) {
    parts.push(cursor.name);
    cursor = cursor.parentId ? accountMap.get(cursor.parentId) ?? null : null;
    depth += 1;
  }

  return normalizeText(parts.join(' '));
}


export const RESULTADO_EJERCICIO = 'Resultado del ejercicio';
export const RESULTADOS_ACUMULADOS = 'Resultados acumulados (ejercicios anteriores)';

export function computeFinancialStatements({
  accounts,
  journalEntries,
  journalLines,
  reportDate,
}: {
  accounts: FirestoreAccount[];
  journalEntries: JournalEntry[];
  journalLines: JournalLine[];
  reportDate: string;
}) {
  const fiscalYearStart = format(startOfYear(new Date(`${reportDate}T00:00:00`)), 'yyyy-MM-dd');
  const accountMap = new Map(accounts.map((account) => [account.id, account]));
  const accountByCode = new Map(accounts.map((account) => [account.code, account]));
  const postedEntries = new Map(
    journalEntries
      .filter((entry) => countsInBooks(entry.status) && entry.date)
      .map((entry) => [entry.id, entry])
  );
  // El asiento de cierre (y su reverso) no es un ingreso ni un gasto del año.
  const closingIds = closingEntryIds(journalEntries);

  const balanceLinesByAccount = new Map<string, JournalLine[]>();
  const resultLinesByAccount = new Map<string, JournalLine[]>();
  const orphanLines: JournalLine[] = [];

  for (const line of journalLines) {
    const entry = postedEntries.get(line.entryId);
    if (!entry?.date) continue;
    if (entry.date > reportDate) continue;

    // Se resuelve la cuenta por id y, si no existe, por código.
    const account =
      (line.accountId && accountMap.get(line.accountId)) || (line.accountCode && accountByCode.get(line.accountCode)) || null;
    if (!account) {
      orphanLines.push(line);
      continue;
    }

    const balanceBucket = balanceLinesByAccount.get(account.id) ?? [];
    balanceBucket.push(line);
    balanceLinesByAccount.set(account.id, balanceBucket);

    if (entry.date >= fiscalYearStart && !closingIds.has(entry.id)) {
      const resultBucket = resultLinesByAccount.get(account.id) ?? [];
      resultBucket.push(line);
      resultLinesByAccount.set(account.id, resultBucket);
    }
  }

  const sections = {
    currentAssets: [] as BalanceRow[],
    nonCurrentAssets: [] as BalanceRow[],
    currentLiabilities: [] as BalanceRow[],
    nonCurrentLiabilities: [] as BalanceRow[],
    equity: [] as BalanceRow[],
    incomes: [] as BalanceRow[],
    expenses: [] as BalanceRow[],
  };

  // Ingresos menos gastos de TODO el historial hasta la fecha: la parte de años
  // anteriores que no se cerró con asientos de cierre va a resultados acumulados.
  let historicalResult = 0;
  const negativeAssets: BalanceRow[] = [];

  for (const account of accounts) {
    // Las cuentas inactivas o de agrupación se muestran igual si tienen saldo:
    // ocultarlas descuadraba el balance sin avisar.
    const hierarchyText = buildHierarchyText(account, accountMap);
    const balanceAmount = sumByAccountNature(account, balanceLinesByAccount.get(account.id) ?? []);

    if (account.type === 'INCOME') historicalResult += balanceAmount;
    if (account.type === 'EXPENSE') historicalResult -= balanceAmount;

    if (Math.abs(balanceAmount) > 0.001) {
      const row = { code: account.code, name: account.name, amount: balanceAmount };
      const balanceGroup = classifyBalanceGroup(account, hierarchyText);

      if (balanceGroup === 'currentAsset') sections.currentAssets.push(row);
      if (balanceGroup === 'nonCurrentAsset') sections.nonCurrentAssets.push(row);
      if (balanceGroup === 'currentLiability') sections.currentLiabilities.push(row);
      if (balanceGroup === 'nonCurrentLiability') sections.nonCurrentLiabilities.push(row);
      if (balanceGroup === 'equity') sections.equity.push(row);
      if ((balanceGroup === 'currentAsset' || balanceGroup === 'nonCurrentAsset') && balanceAmount < -0.001) {
        negativeAssets.push(row);
      }
    }

    const resultAmount = sumByAccountNature(account, resultLinesByAccount.get(account.id) ?? []);
    if (Math.abs(resultAmount) > 0.001) {
      const row = { code: account.code, name: account.name, amount: resultAmount };
      if (account.type === 'INCOME') sections.incomes.push(row);
      if (account.type === 'EXPENSE') sections.expenses.push(row);
    }
  }

  const sortRows = (rows: BalanceRow[]) => rows.sort((a, b) => a.code.localeCompare(b.code, 'es'));
  Object.values(sections).forEach(sortRows);

  const sum = (rows: BalanceRow[]) => rows.reduce((total, row) => total + row.amount, 0);
  const incomes = sum(sections.incomes);
  const expenses = sum(sections.expenses);
  const netIncome = incomes - expenses;
  // Parte del resultado del año que el asiento de cierre ya pasó a una cuenta de patrimonio.
  const closedThisYear = closedResult(accounts, journalEntries, journalLines, fiscalYearStart, reportDate);
  const openResult = netIncome - closedThisYear;
  const retainedEarnings = historicalResult - openResult;

  // El resultado se suma al patrimonio: sin esto el balance nunca cuadra mientras
  // no se registre el asiento de cierre.
  if (Math.abs(retainedEarnings) > 0.001) {
    sections.equity.push({ code: '', name: RESULTADOS_ACUMULADOS, amount: retainedEarnings });
  }
  if (Math.abs(openResult) > 0.001) {
    sections.equity.push({ code: '', name: RESULTADO_EJERCICIO, amount: openResult });
  }

  const totals = {
    currentAssets: sum(sections.currentAssets),
    nonCurrentAssets: sum(sections.nonCurrentAssets),
    currentLiabilities: sum(sections.currentLiabilities),
    nonCurrentLiabilities: sum(sections.nonCurrentLiabilities),
    equity: sum(sections.equity),
    incomes,
    expenses,
  };

  const totalAssets = totals.currentAssets + totals.nonCurrentAssets;
  const totalLiabilities = totals.currentLiabilities + totals.nonCurrentLiabilities;
  const totalLiabilitiesAndEquity = totalLiabilities + totals.equity;
  const round = (value: number) => Math.round(value * 100) / 100;

  const orphanDebe = orphanLines.reduce((total, line) => total + numberValue(line.debe), 0);
  const orphanHaber = orphanLines.reduce((total, line) => total + numberValue(line.haber), 0);

  return {
    sections,
    totals,
    totalAssets,
    totalLiabilities,
    totalLiabilitiesAndEquity,
    difference: round(totalAssets - totalLiabilitiesAndEquity),
    grossProfit: netIncome,
    netIncome,
    retainedEarnings,
    debtRatio: totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : 0,
    equityRatio: totalAssets > 0 ? (totals.equity / totalAssets) * 100 : 0,
    currentRatio: totals.currentLiabilities > 0 ? totals.currentAssets / totals.currentLiabilities : null,
    grossMargin: incomes > 0 ? (netIncome / incomes) * 100 : 0,
    netMargin: incomes > 0 ? (netIncome / incomes) * 100 : 0,
    warnings: {
      // Movimientos con cuentas que ya no existen en el plan de cuentas.
      orphanLines: orphanLines.length,
      orphanNet: round(orphanDebe - orphanHaber),
      // Activos con saldo acreedor (por ejemplo, caja chica negativa): revisar asientos.
      negativeAssets,
    },
  };
}

/**
 * Usa el código y nombre ACTUALES del plan de cuentas en cada línea. Las líneas
 * guardan el nombre que tenía la cuenta al registrarse; si la cuenta se renombró,
 * el Balance de Comprobación y el Libro Mayor mostraban otro nombre que el
 * Balance General (por ejemplo, 1200 "Caja" vs. "Cuentas por cobrar").
 */
export function withChartNames<T extends { accountId?: string; accountCode?: string; accountName?: string }>(
  lines: T[],
  accounts: { id: string; code: string; name: string }[]
): T[] {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const byCode = new Map(accounts.map((account) => [account.code, account]));
  return lines.map((line) => {
    const account = (line.accountId && byId.get(line.accountId)) || (line.accountCode && byCode.get(line.accountCode));
    return account ? { ...line, accountCode: account.code, accountName: account.name } : line;
  });
}
