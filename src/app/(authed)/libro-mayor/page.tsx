'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Search, ChevronDown, ArrowUpRight, Book, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';

type CuentaMayor = {
  codigo: string;
  nombre: string;
  saldoInicial: number;
  movimientos: number;
  saldoFinal: number;
  status: string;
};

const formatCurrency = (value: number) =>
  `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function LibroMayorPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const { userProfile, user } = useAuth();
  const [cuentas, setCuentas] = useState<CuentaMayor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadLedger = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/reports/general-ledger?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar el libro mayor.');
      setCuentas(result.accounts ?? []);
      setLoadError(null);
    } catch (error: any) {
      setCuentas([]);
      setLoadError(error.message || 'No se pudo cargar el libro mayor.');
    } finally {
      setIsLoading(false);
    }
  }, [user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const filteredCuentas = useMemo(() => {
    const normalized = searchTerm.trim().toLowerCase();
    if (!normalized) return cuentas;
    return cuentas.filter((cuenta) =>
      `${cuenta.codigo} ${cuenta.nombre}`.toLowerCase().includes(normalized)
    );
  }, [cuentas, searchTerm]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Libro Mayor
            </h1>
            <p className="text-sm text-muted-foreground">
              Movimientos detallados por cuenta contable
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="flex flex-col items-center gap-4 md:flex-row">
            <div className="relative w-full flex-grow">
              <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar cuenta por nombre o código..."
                className="w-full pl-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="relative w-full md:max-w-xs">
              <Button
                variant="outline"
                className="w-full justify-between text-muted-foreground"
                disabled
              >
                Acumulado actual
                <ChevronDown className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            {isLoading ? (
              <>
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-40 w-full" />
              </>
            ) : loadError ? (
              <Card className="rounded-[5px]">
                <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center text-destructive">
                  <Book className="h-12 w-12" />
                  <h3 className="text-xl font-semibold">No se pudo cargar el libro mayor</h3>
                  <p className="text-sm">{loadError}</p>
                </CardContent>
              </Card>
            ) : filteredCuentas.length > 0 ? (
              filteredCuentas.map((cuenta) => (
                <Card key={cuenta.codigo} className="overflow-hidden rounded-[5px] shadow-sm">
                  <CardHeader className="flex flex-row items-start justify-between gap-4 p-4">
                    <div>
                      <p className="text-xs font-mono text-muted-foreground">{cuenta.codigo}</p>
                      <h3 className="text-lg font-semibold tracking-tight">{cuenta.nombre}</h3>
                    </div>
                    <Badge
                      variant="outline"
                      className="border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-400"
                    >
                      {cuenta.status}
                    </Badge>
                  </CardHeader>
                  <CardContent className="px-4 pb-4">
                    <div className="space-y-3 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Saldo Inicial:</span>
                        <span className="font-medium">{formatCurrency(cuenta.saldoInicial)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Movimientos:</span>
                        <span className="font-medium">{cuenta.movimientos}</span>
                      </div>
                      <Separator />
                      <div className="flex items-center justify-between text-base font-semibold">
                        <span className="text-foreground">Saldo Final:</span>
                        <div className="flex items-center gap-1 text-green-600 dark:text-green-500">
                          <ArrowUpRight className="h-4 w-4" />
                          <span>{formatCurrency(cuenta.saldoFinal)}</span>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                  <CardFooter className="bg-muted/50 px-4 py-2">
                    <Link
                      href={`/libro-mayor/${cuenta.codigo}`}
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      Ver detalle &gt;
                    </Link>
                  </CardFooter>
                </Card>
              ))
            ) : (
              <Card className="rounded-[5px]">
                <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                  <Book className="h-12 w-12 text-muted-foreground" />
                  <h3 className="text-xl font-semibold text-foreground">
                    No hay cuentas con movimientos
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Cuando registres asientos contables, las cuentas mayorizadas aparecerán aquí.
                  </p>
                  <Button asChild className="rounded-[3px]">
                    <Link href="/libro-diario/nuevo">
                      <Plus className="mr-2 h-4 w-4" />
                      Registrar Asiento
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
