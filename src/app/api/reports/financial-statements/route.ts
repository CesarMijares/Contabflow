import { NextRequest, NextResponse } from 'next/server';
import { format, startOfYear } from 'date-fns';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  getDefaultAccountNature,
  type ChartAccountNature,
  type ChartAccountType,
  type FinancialStatementGroup,
} from '@/lib/chart-of-accounts-import';

type FirestoreAccount = {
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

type JournalEntry = {
  id: string;
  date?: string;
  status?: string;
};

type JournalLine = {
  id: string;
  entryId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
};

type BalanceRow = {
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

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const reportDate = String(request.nextUrl.searchParams.get('reportDate') || '').trim();

    if (!companyId || !reportDate) {
      return NextResponse.json({ error: 'companyId y reportDate son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar estados financieros.');
    await requireCompanyPlan(companyId, 'basic', 'Estados Financieros', 'consultar estados financieros');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [accountsSnap, entriesSnap, linesSnap] = await Promise.all([
      companyRef.collection('chart_of_accounts').get(),
      companyRef.collection('journal_entries').get(),
      companyRef.collection('journal_lines').get(),
    ]);

    const accounts = accountsSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<FirestoreAccount, 'id'>),
    }));
    const journalEntries = entriesSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<JournalEntry, 'id'>),
    }));
    const journalLines = linesSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<JournalLine, 'id'>),
    }));

    const fiscalYearStart = format(startOfYear(new Date(`${reportDate}T00:00:00`)), 'yyyy-MM-dd');
    const accountMap = new Map(accounts.map((account) => [account.id, account]));
    const postedEntries = new Map(
      journalEntries
        .filter((entry) => (entry.status ?? 'POSTED') === 'POSTED' && entry.date)
        .map((entry) => [entry.id, entry])
    );

    const balanceLinesByAccount = new Map<string, JournalLine[]>();
    const resultLinesByAccount = new Map<string, JournalLine[]>();

    for (const line of journalLines) {
      const entry = postedEntries.get(line.entryId);
      if (!entry?.date) continue;
      if (entry.date > reportDate) continue;

      const accountKey = line.accountId || line.accountCode;
      if (!accountKey) continue;

      const balanceBucket = balanceLinesByAccount.get(accountKey) ?? [];
      balanceBucket.push(line);
      balanceLinesByAccount.set(accountKey, balanceBucket);

      if (entry.date >= fiscalYearStart) {
        const resultBucket = resultLinesByAccount.get(accountKey) ?? [];
        resultBucket.push(line);
        resultLinesByAccount.set(accountKey, resultBucket);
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

    for (const account of accounts) {
      if (account.isActive === false) continue;
      if (account.acceptsEntries === false) continue;

      const balanceKey = account.id || account.code;
      const hierarchyText = buildHierarchyText(account, accountMap);
      const balanceAmount = sumByAccountNature(account, balanceLinesByAccount.get(balanceKey) ?? []);

      if (Math.abs(balanceAmount) > 0.001) {
        const row = { code: account.code, name: account.name, amount: balanceAmount };
        const balanceGroup = classifyBalanceGroup(account, hierarchyText);

        if (balanceGroup === 'currentAsset') sections.currentAssets.push(row);
        if (balanceGroup === 'nonCurrentAsset') sections.nonCurrentAssets.push(row);
        if (balanceGroup === 'currentLiability') sections.currentLiabilities.push(row);
        if (balanceGroup === 'nonCurrentLiability') sections.nonCurrentLiabilities.push(row);
        if (balanceGroup === 'equity') sections.equity.push(row);
      }

      const resultAmount = sumByAccountNature(account, resultLinesByAccount.get(balanceKey) ?? []);
      if (Math.abs(resultAmount) > 0.001) {
        const row = { code: account.code, name: account.name, amount: resultAmount };
        if (account.type === 'INCOME') sections.incomes.push(row);
        if (account.type === 'EXPENSE') sections.expenses.push(row);
      }
    }

    const sortRows = (rows: BalanceRow[]) => rows.sort((a, b) => a.code.localeCompare(b.code, 'es'));
    Object.values(sections).forEach(sortRows);

    const totals = {
      currentAssets: sections.currentAssets.reduce((sum, row) => sum + row.amount, 0),
      nonCurrentAssets: sections.nonCurrentAssets.reduce((sum, row) => sum + row.amount, 0),
      currentLiabilities: sections.currentLiabilities.reduce((sum, row) => sum + row.amount, 0),
      nonCurrentLiabilities: sections.nonCurrentLiabilities.reduce((sum, row) => sum + row.amount, 0),
      equity: sections.equity.reduce((sum, row) => sum + row.amount, 0),
      incomes: sections.incomes.reduce((sum, row) => sum + row.amount, 0),
      expenses: sections.expenses.reduce((sum, row) => sum + row.amount, 0),
    };

    const totalAssets = totals.currentAssets + totals.nonCurrentAssets;
    const totalLiabilities = totals.currentLiabilities + totals.nonCurrentLiabilities;
    const totalLiabilitiesAndEquity = totalLiabilities + totals.equity;
    const grossProfit = totals.incomes - totals.expenses;
    const netIncome = grossProfit;

    return NextResponse.json({
      sections,
      totals,
      totalAssets,
      totalLiabilities,
      totalLiabilitiesAndEquity,
      difference: totalAssets - totalLiabilitiesAndEquity,
      grossProfit,
      netIncome,
      debtRatio: totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : 0,
      equityRatio: totalAssets > 0 ? (totals.equity / totalAssets) * 100 : 0,
      currentRatio: totals.currentLiabilities > 0 ? totals.currentAssets / totals.currentLiabilities : null,
      grossMargin: totals.incomes > 0 ? (grossProfit / totals.incomes) * 100 : 0,
      netMargin: totals.incomes > 0 ? (netIncome / totals.incomes) * 100 : 0,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo generar estados financieros.' },
      { status: 500 }
    );
  }
}
