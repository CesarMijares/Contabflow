'use client';

import { useMemo, useState } from 'react';
import { collection, query } from 'firebase/firestore';
import { format, startOfYear } from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar as CalendarIcon, CheckCircle2, Download, Printer, TriangleAlert } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';
import { cn } from '@/lib/utils';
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
  description?: string;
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

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const formatPercent = (value: number) =>
  `${new Intl.NumberFormat('es-EC', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)}%`;

const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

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
  const debe = lines.reduce((sum, line) => sum + Number(line.debe ?? 0), 0);
  const haber = lines.reduce((sum, line) => sum + Number(line.haber ?? 0), 0);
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

function FinancialSection({
  title,
  rows,
  totalLabel,
  totalClassName,
}: {
  title: string;
  rows: BalanceRow[];
  totalLabel: string;
  totalClassName?: string;
}) {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);

  return (
    <div className="overflow-hidden rounded-md border">
      <div className="bg-primary p-3 font-bold text-primary-foreground">{title}</div>
      <div className="space-y-2 p-4">
        {rows.length > 0 ? (
          rows.map((row) => (
            <div key={`${row.code}-${row.name}`} className="flex justify-between gap-4 text-sm">
              <span className="truncate">
                {row.code} {row.name}
              </span>
              <span className="font-medium">{formatCurrency(row.amount)}</span>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">No hay saldos para este bloque.</p>
        )}
      </div>
      <div className={cn('flex justify-between border-t bg-muted/50 p-3 font-bold', totalClassName)}>
        <span>{totalLabel}</span>
        <span>{formatCurrency(total)}</span>
      </div>
    </div>
  );
}

function SummaryMetric({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'success' | 'danger';
}) {
  const toneClass =
    tone === 'success'
      ? 'text-green-600'
      : tone === 'danger'
        ? 'text-red-600'
        : 'text-foreground';

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className={cn('text-2xl font-bold', toneClass)}>{value}</p>
      </CardContent>
    </Card>
  );
}

export default function EstadosFinancierosPage() {
  const [activeTab, setActiveTab] = useState('balance');
  const [reportDate, setReportDate] = useState<Date | undefined>(new Date());
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const accountsQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(collection(firestore, 'companies', userProfile.activeCompanyId, 'chart_of_accounts'));
  }, [firestore, userProfile?.activeCompanyId]);

  const journalEntriesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(collection(firestore, 'companies', userProfile.activeCompanyId, 'journal_entries'));
  }, [firestore, userProfile?.activeCompanyId]);

  const journalLinesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(collection(firestore, 'companies', userProfile.activeCompanyId, 'journal_lines'));
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: accounts, isLoading: isLoadingAccounts } = useCollection<FirestoreAccount>(accountsQuery);
  const { data: journalEntries, isLoading: isLoadingEntries } = useCollection<JournalEntry>(journalEntriesQuery);
  const { data: journalLines, isLoading: isLoadingLines } = useCollection<JournalLine>(journalLinesQuery);

  const reportDateString = reportDate ? format(reportDate, 'yyyy-MM-dd') : null;
  const fiscalYearStart = reportDate ? format(startOfYear(reportDate), 'yyyy-MM-dd') : null;

  const financialData = useMemo(() => {
    const accountMap = new Map((accounts ?? []).map((account) => [account.id, account]));
    const postedEntries = new Map(
      (journalEntries ?? [])
        .filter((entry) => (entry.status ?? 'POSTED') === 'POSTED' && entry.date)
        .map((entry) => [entry.id, entry])
    );

    const balanceLinesByAccount = new Map<string, JournalLine[]>();
    const resultLinesByAccount = new Map<string, JournalLine[]>();

    for (const line of journalLines ?? []) {
      const entry = postedEntries.get(line.entryId);
      if (!entry?.date) continue;
      if (reportDateString && entry.date > reportDateString) continue;

      const accountKey = line.accountId || line.accountCode;
      if (!accountKey) continue;

      const balanceBucket = balanceLinesByAccount.get(accountKey) ?? [];
      balanceBucket.push(line);
      balanceLinesByAccount.set(accountKey, balanceBucket);

      if (fiscalYearStart && entry.date >= fiscalYearStart) {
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

    for (const account of accounts ?? []) {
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

    const sortRows = (rows: BalanceRow[]) => rows.sort((a, b) => a.code.localeCompare(b.code));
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
    const debtRatio = totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : 0;
    const equityRatio = totalAssets > 0 ? (totals.equity / totalAssets) * 100 : 0;
    const currentRatio =
      totals.currentLiabilities > 0 ? totals.currentAssets / totals.currentLiabilities : null;

    return {
      sections,
      totals,
      totalAssets,
      totalLiabilities,
      totalLiabilitiesAndEquity,
      difference: totalAssets - totalLiabilitiesAndEquity,
      grossProfit,
      netIncome,
      debtRatio,
      equityRatio,
      currentRatio,
      grossMargin: totals.incomes > 0 ? (grossProfit / totals.incomes) * 100 : 0,
      netMargin: totals.incomes > 0 ? (netIncome / totals.incomes) * 100 : 0,
    };
  }, [accounts, fiscalYearStart, journalEntries, journalLines, reportDateString]);

  const isLoading = isLoadingAccounts || isLoadingEntries || isLoadingLines;
  const isBalanced = Math.abs(financialData.difference) < 0.001;

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Estados Financieros
            </h1>
            <p className="text-sm text-muted-foreground">
              Balance general y estado de resultados basados en movimientos reales.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn('justify-start text-left font-normal', !reportDate && 'text-muted-foreground')}
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {reportDate ? format(reportDate, 'PPP', { locale: es }) : 'Elegir fecha'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar mode="single" selected={reportDate} onSelect={setReportDate} initialFocus locale={es} />
            </PopoverContent>
          </Popover>
          <Button variant="outline" disabled>
            <Download className="mr-2 h-4 w-4" />
            Exportar
          </Button>
          <Button disabled>
            <Printer className="mr-2 h-4 w-4" />
            Imprimir
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl space-y-6">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-2 md:w-auto md:inline-flex">
              <TabsTrigger value="balance">Balance General</TabsTrigger>
              <TabsTrigger value="resultados">Estado de Resultados</TabsTrigger>
            </TabsList>

            <TabsContent value="balance" className="mt-6 space-y-6">
              {isLoading ? (
                <div className="space-y-4">
                  <Skeleton className="h-48 w-full" />
                  <Skeleton className="h-48 w-full" />
                  <Skeleton className="h-32 w-full" />
                </div>
              ) : (
                <>
                  <Card className="rounded-[5px]">
                    <CardHeader className="flex flex-row items-center justify-between">
                      <div>
                        <CardTitle className="font-headline text-xl">Balance General</CardTitle>
                        <CardDescription>
                          Al {reportDate ? format(reportDate, "dd 'de' MMMM 'de' yyyy", { locale: es }) : 'corte seleccionado'}
                        </CardDescription>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-6">
                      <div className="grid gap-6 xl:grid-cols-2">
                        <div className="space-y-6">
                          <FinancialSection
                            title="ACTIVOS CORRIENTES"
                            rows={financialData.sections.currentAssets}
                            totalLabel="TOTAL ACTIVOS CORRIENTES"
                            totalClassName="text-blue-600"
                          />
                          <FinancialSection
                            title="ACTIVOS NO CORRIENTES"
                            rows={financialData.sections.nonCurrentAssets}
                            totalLabel="TOTAL ACTIVOS NO CORRIENTES"
                            totalClassName="text-blue-600"
                          />
                          <div className="flex justify-between rounded-md border bg-muted/50 p-3 font-bold">
                            <span>TOTAL ACTIVOS</span>
                            <span className="text-blue-600">{formatCurrency(financialData.totalAssets)}</span>
                          </div>
                        </div>

                        <div className="space-y-6">
                          <FinancialSection
                            title="PASIVOS CORRIENTES"
                            rows={financialData.sections.currentLiabilities}
                            totalLabel="TOTAL PASIVOS CORRIENTES"
                            totalClassName="text-red-600"
                          />
                          <FinancialSection
                            title="PASIVOS NO CORRIENTES"
                            rows={financialData.sections.nonCurrentLiabilities}
                            totalLabel="TOTAL PASIVOS NO CORRIENTES"
                            totalClassName="text-red-600"
                          />
                          <FinancialSection
                            title="PATRIMONIO"
                            rows={financialData.sections.equity}
                            totalLabel="TOTAL PATRIMONIO"
                            totalClassName="text-violet-600"
                          />
                          <div className="flex justify-between rounded-md border bg-muted/50 p-3 font-bold">
                            <span>TOTAL PASIVO Y PATRIMONIO</span>
                            <span className="text-blue-600">
                              {formatCurrency(financialData.totalLiabilitiesAndEquity)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {isBalanced ? (
                    <Alert className="border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300">
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                      <AlertDescription className="font-semibold">
                        El balance general está cuadrado.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Alert variant="destructive">
                      <TriangleAlert className="h-4 w-4" />
                      <AlertDescription>
                        Existe una diferencia de {formatCurrency(Math.abs(financialData.difference))} entre activos y pasivo más patrimonio.
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="grid gap-4 md:grid-cols-3">
                    <SummaryMetric
                      label="Razón corriente"
                      value={financialData.currentRatio !== null ? financialData.currentRatio.toFixed(2) : 'N/A'}
                      tone={financialData.currentRatio !== null && financialData.currentRatio >= 1 ? 'success' : 'default'}
                    />
                    <SummaryMetric
                      label="Razón de endeudamiento"
                      value={formatPercent(financialData.debtRatio)}
                      tone={financialData.debtRatio <= 60 ? 'success' : 'default'}
                    />
                    <SummaryMetric
                      label="Autonomía financiera"
                      value={formatPercent(financialData.equityRatio)}
                      tone={financialData.equityRatio >= 40 ? 'success' : 'default'}
                    />
                  </div>
                </>
              )}
            </TabsContent>

            <TabsContent value="resultados" className="mt-6 space-y-6">
              {isLoading ? (
                <div className="space-y-4">
                  <Skeleton className="h-56 w-full" />
                  <Skeleton className="h-32 w-full" />
                </div>
              ) : (
                <>
                  <Card className="rounded-[5px]">
                    <CardHeader>
                      <CardTitle className="font-headline text-xl">Estado de Resultados</CardTitle>
                      <CardDescription>
                        Del {reportDate ? format(startOfYear(reportDate), "dd 'de' MMMM 'de' yyyy", { locale: es }) : '-'} al{' '}
                        {reportDate ? format(reportDate, "dd 'de' MMMM 'de' yyyy", { locale: es }) : '-'}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <FinancialSection
                        title="INGRESOS"
                        rows={financialData.sections.incomes}
                        totalLabel="TOTAL INGRESOS"
                        totalClassName="text-green-600"
                      />
                      <FinancialSection
                        title="GASTOS Y COSTOS"
                        rows={financialData.sections.expenses}
                        totalLabel="TOTAL GASTOS Y COSTOS"
                        totalClassName="text-red-600"
                      />

                      <div className="flex items-center justify-between rounded-md border border-blue-200 bg-blue-50/60 p-4">
                        <div>
                          <p className="font-semibold text-blue-900">Utilidad operativa</p>
                          <p className="text-sm text-blue-800">
                            Margen bruto/operativo: {formatPercent(financialData.grossMargin)}
                          </p>
                        </div>
                        <p className={cn('text-2xl font-bold', financialData.grossProfit >= 0 ? 'text-blue-600' : 'text-red-600')}>
                          {formatCurrency(financialData.grossProfit)}
                        </p>
                      </div>

                      <div className="flex items-center justify-between rounded-md bg-green-600 p-4 text-white">
                        <div>
                          <p className="font-bold text-lg">UTILIDAD NETA</p>
                          <p className="text-sm">Margen neto: {formatPercent(financialData.netMargin)}</p>
                        </div>
                        <p className="text-2xl font-bold">{formatCurrency(financialData.netIncome)}</p>
                      </div>
                    </CardContent>
                  </Card>

                  <div className="grid gap-4 md:grid-cols-3">
                    <SummaryMetric
                      label="Ingresos del período"
                      value={formatCurrency(financialData.totals.incomes)}
                      tone="success"
                    />
                    <SummaryMetric
                      label="Gastos del período"
                      value={formatCurrency(financialData.totals.expenses)}
                      tone="danger"
                    />
                    <SummaryMetric
                      label="Margen neto"
                      value={formatPercent(financialData.netMargin)}
                      tone={financialData.netIncome >= 0 ? 'success' : 'danger'}
                    />
                  </div>
                </>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}
