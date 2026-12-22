'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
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
import { Skeleton } from '@/components/ui/skeleton';

type CuentaTesoreria = {
  id: string;
  tercero: string;
  referencia: string;
  vencimiento: string;
  monto: number;
  estado: 'Pendiente' | 'Pagado' | 'Cobrado';
};

const formatCurrency = (value: number) =>
  `$${value.toLocaleString('es-EC', {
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
  const { user, userProfile } = useAuth();
  const [treasuryData, setTreasuryData] = useState<{
    saldoBancos: number;
    bancos: { id: string; etiqueta: string; saldo: number }[];
    cuentasPorCobrar: CuentaTesoreria[];
    cuentasPorPagar: CuentaTesoreria[];
  }>({
    saldoBancos: 0,
    bancos: [],
    cuentasPorCobrar: [],
    cuentasPorPagar: [],
  });
  const [isLoading, setIsLoading] = useState(true);

  const loadTreasury = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId) {
      setTreasuryData({ saldoBancos: 0, bancos: [], cuentasPorCobrar: [], cuentasPorPagar: [] });
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tesoreria/summary?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar tesorería.');
      }
      setTreasuryData({
        saldoBancos: Number(result?.saldoBancos ?? 0),
        bancos: result?.bancos ?? [],
        cuentasPorCobrar: (result?.cuentasPorCobrar ?? []) as CuentaTesoreria[],
        cuentasPorPagar: (result?.cuentasPorPagar ?? []) as CuentaTesoreria[],
      });
    } finally {
      setIsLoading(false);
    }
  }, [user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadTreasury();
  }, [loadTreasury]);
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
              <CardContent className="space-y-1 text-sm">
                {treasuryData.bancos.length > 1
                  ? treasuryData.bancos.map((banco) => (
                      <div key={banco.id} className="flex justify-between gap-3">
                        <span className="min-w-0 break-words text-muted-foreground">{banco.etiqueta}</span>
                        <span className="tabular-nums">{formatCurrency(banco.saldo)}</span>
                      </div>
                    ))
                  : null}
                <Link href="/cuentas-bancarias" className="inline-block text-blue-700 underline">
                  Administrar cuentas
                </Link>
              </CardContent>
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
