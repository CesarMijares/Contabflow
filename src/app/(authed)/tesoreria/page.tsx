'use client';

import { useMemo } from 'react';
import { collection, query } from 'firebase/firestore';
import { SidebarTrigger } from '@/components/ui/sidebar';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Landmark, ArrowDownCircle, ArrowUpCircle, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';
import { Skeleton } from '@/components/ui/skeleton';

type JournalLine = {
  id: string;
  entryId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
};

type JournalEntry = {
  id: string;
  date: string;
  description: string;
};

type ChartAccount = {
  id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
};

type CuentaTesoreria = {
  id: string;
  tercero: string;
  referencia: string;
  vencimiento: string;
  monto: number;
  estado: 'Pendiente' | 'Pagado' | 'Cobrado';
};

const formatCurrency = (value: number) =>
  `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getStatusBadge = (estado: CuentaTesoreria['estado']) => {
  switch (estado) {
    case 'Pendiente':
      return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300';
    case 'Pagado':
    case 'Cobrado':
      return 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-300';
    default:
      return 'bg-gray-100 text-gray-800';
  }
};

export default function TesoreriaPage() {
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const journalLinesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'journal_lines'
      )
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const journalEntriesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'journal_entries'
      )
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const chartAccountsQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'chart_of_accounts'
      )
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: journalLines, isLoading: isLoadingLines } =
    useCollection<JournalLine>(journalLinesQuery);
  const { data: journalEntries, isLoading: isLoadingEntries } =
    useCollection<JournalEntry>(journalEntriesQuery);
  const { data: chartAccounts, isLoading: isLoadingAccounts } =
    useCollection<ChartAccount>(chartAccountsQuery);

  const treasuryData = useMemo(() => {
    const entryMap = new Map((journalEntries ?? []).map((entry) => [entry.id, entry]));
    const accountMap = new Map((chartAccounts ?? []).map((account) => [account.code, account]));

    const bankCodes = new Set(
      (chartAccounts ?? [])
        .filter(
          (account) =>
            account.type === 'ASSET' &&
            account.name.toLowerCase().includes('banco')
        )
        .map((account) => account.code)
    );

    const receivableCodes = new Set(
      (chartAccounts ?? [])
        .filter(
          (account) =>
            account.type === 'ASSET' &&
            account.name.toLowerCase().includes('cobrar')
        )
        .map((account) => account.code)
    );

    const payableCodes = new Set(
      (chartAccounts ?? [])
        .filter(
          (account) =>
            account.type === 'LIABILITY' &&
            account.name.toLowerCase().includes('pagar')
        )
        .map((account) => account.code)
    );

    let saldoBancos = 0;
    const cuentasPorCobrar: CuentaTesoreria[] = [];
    const cuentasPorPagar: CuentaTesoreria[] = [];

    for (const line of journalLines ?? []) {
      const accountCode = line.accountCode || line.accountId;
      const entry = entryMap.get(line.entryId);
      const description = entry?.description || line.accountName || 'Movimiento contable';
      const reference = line.entryId || 'Sin referencia';
      const date = entry?.date || '';
      const account = accountMap.get(accountCode);
      const normalizedName = account?.name?.toLowerCase() || line.accountName?.toLowerCase() || '';

      if (bankCodes.has(accountCode) || normalizedName.includes('banco')) {
        saldoBancos += Number(line.debe ?? 0) - Number(line.haber ?? 0);
      }

      if (receivableCodes.has(accountCode) || normalizedName.includes('cobrar')) {
        const net = Number(line.debe ?? 0) - Number(line.haber ?? 0);
        cuentasPorCobrar.push({
          id: line.id,
          tercero: description,
          referencia: reference,
          vencimiento: date,
          monto: Math.abs(net),
          estado: net > 0 ? 'Pendiente' : 'Cobrado',
        });
      }

      if (payableCodes.has(accountCode) || normalizedName.includes('pagar')) {
        const net = Number(line.haber ?? 0) - Number(line.debe ?? 0);
        cuentasPorPagar.push({
          id: line.id,
          tercero: description,
          referencia: reference,
          vencimiento: date,
          monto: Math.abs(net),
          estado: net > 0 ? 'Pendiente' : 'Pagado',
        });
      }
    }

    return {
      saldoBancos,
      cuentasPorCobrar: cuentasPorCobrar.filter((item) => item.monto > 0),
      cuentasPorPagar: cuentasPorPagar.filter((item) => item.monto > 0),
    };
  }, [chartAccounts, journalEntries, journalLines]);

  const isLoading = isLoadingLines || isLoadingEntries || isLoadingAccounts;
  const totalPorCobrar = treasuryData.cuentasPorCobrar
    .filter((item) => item.estado === 'Pendiente')
    .reduce((sum, item) => sum + item.monto, 0);
  const totalPorPagar = treasuryData.cuentasPorPagar
    .filter((item) => item.estado === 'Pendiente')
    .reduce((sum, item) => sum + item.monto, 0);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Tesorería
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona el flujo de efectivo de tu negocio.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-8">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-2">
                  <Landmark className="h-4 w-4" />
                  Saldo Total en Bancos
                </CardDescription>
                <CardTitle className="text-3xl text-blue-600">
                  {isLoading ? <Skeleton className="h-9 w-28" /> : formatCurrency(treasuryData.saldoBancos)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-2">
                  <ArrowDownCircle className="h-4 w-4 text-green-600" />
                  Total por Cobrar
                </CardDescription>
                <CardTitle className="text-3xl text-green-600">
                  {isLoading ? <Skeleton className="h-9 w-28" /> : formatCurrency(totalPorCobrar)}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-2">
                  <ArrowUpCircle className="h-4 w-4 text-red-600" />
                  Total por Pagar
                </CardDescription>
                <CardTitle className="text-3xl text-red-600">
                  {isLoading ? <Skeleton className="h-9 w-28" /> : formatCurrency(totalPorPagar)}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Cuentas por Cobrar</CardTitle>
                <CardDescription>
                  Saldos detectados en cuentas contables por cobrar.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : treasuryData.cuentasPorCobrar.length > 0 ? (
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Origen</TableHead>
                          <TableHead>Fecha</TableHead>
                          <TableHead className="text-right">Monto</TableHead>
                          <TableHead>Estado</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {treasuryData.cuentasPorCobrar.map((cuenta) => (
                          <TableRow key={cuenta.id}>
                            <TableCell className="font-medium">{cuenta.tercero}</TableCell>
                            <TableCell>{cuenta.vencimiento || 'Sin fecha'}</TableCell>
                            <TableCell className="text-right font-mono">
                              {formatCurrency(cuenta.monto)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={cn('border-transparent', getStatusBadge(cuenta.estado))}
                              >
                                {cuenta.estado}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-md border py-10 text-center">
                    <Wallet className="h-10 w-10 text-muted-foreground" />
                    <p className="font-medium">No hay saldos por cobrar</p>
                    <p className="text-sm text-muted-foreground">
                      Cuando registres movimientos sobre cuentas por cobrar, aparecerán aquí.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Cuentas por Pagar</CardTitle>
                <CardDescription>
                  Saldos detectados en cuentas contables por pagar.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : treasuryData.cuentasPorPagar.length > 0 ? (
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Origen</TableHead>
                          <TableHead>Fecha</TableHead>
                          <TableHead className="text-right">Monto</TableHead>
                          <TableHead>Estado</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {treasuryData.cuentasPorPagar.map((cuenta) => (
                          <TableRow key={cuenta.id}>
                            <TableCell className="font-medium">{cuenta.tercero}</TableCell>
                            <TableCell>{cuenta.vencimiento || 'Sin fecha'}</TableCell>
                            <TableCell className="text-right font-mono">
                              {formatCurrency(cuenta.monto)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={cn('border-transparent', getStatusBadge(cuenta.estado))}
                              >
                                {cuenta.estado}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-md border py-10 text-center">
                    <Wallet className="h-10 w-10 text-muted-foreground" />
                    <p className="font-medium">No hay saldos por pagar</p>
                    <p className="text-sm text-muted-foreground">
                      Cuando registres movimientos sobre cuentas por pagar, aparecerán aquí.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
