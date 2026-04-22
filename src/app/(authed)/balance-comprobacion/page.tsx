'use client';

import { useMemo, useState } from 'react';
import { collection, query } from 'firebase/firestore';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Calendar as CalendarIcon, Printer, Download, CheckCircle2, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';

type JournalLine = {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
};

const formatCurrency = (value: number) =>
  value !== 0
    ? `$${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : '';

export default function BalanceComprobacionPage() {
  const [date, setDate] = useState<Date | undefined>(new Date());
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

  const { data: journalLines, isLoading } = useCollection<JournalLine>(journalLinesQuery);

  const trialBalanceData = useMemo(() => {
    const grouped = new Map<
      string,
      { codigo: string; cuenta: string; debe: number; haber: number }
    >();

    for (const line of journalLines ?? []) {
      const key = line.accountId || line.accountCode;
      if (!key) continue;

      const current = grouped.get(key) ?? {
        codigo: line.accountCode || key,
        cuenta: line.accountName || 'Cuenta sin nombre',
        debe: 0,
        haber: 0,
      };

      current.debe += Number(line.debe ?? 0);
      current.haber += Number(line.haber ?? 0);
      grouped.set(key, current);
    }

    return Array.from(grouped.values()).sort((a, b) => a.codigo.localeCompare(b.codigo));
  }, [journalLines]);

  const totalDebe = trialBalanceData.reduce((sum, item) => sum + item.debe, 0);
  const totalHaber = trialBalanceData.reduce((sum, item) => sum + item.haber, 0);
  const diferencia = totalDebe - totalHaber;
  const isBalanced = Math.abs(diferencia) < 0.001;

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Balance de Comprobación
            </h1>
            <p className="text-sm text-muted-foreground">
              Verifica la igualdad de débitos y créditos.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="rounded-[3px]" disabled>
            <Download className="mr-2 h-4 w-4" />
            Exportar
          </Button>
          <Button className="rounded-[3px]" disabled>
            <Printer className="mr-2 h-4 w-4" />
            Imprimir
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Card className="rounded-[5px]">
            <CardHeader>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="font-headline text-xl">
                    Informe de Comprobación
                  </CardTitle>
                  <CardDescription>
                    Resume los saldos de todas las cuentas del libro mayor.
                  </CardDescription>
                </div>
                <div className="w-full sm:w-auto">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className={cn(
                          'w-full justify-start rounded-[3px] text-left font-normal',
                          !date && 'text-muted-foreground'
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {date ? (
                          <span>Al {format(date, 'PPP', { locale: es })}</span>
                        ) : (
                          <span>Elige una fecha</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={date}
                        onSelect={setDate}
                        initialFocus
                        locale={es}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="w-[150px]">Código</TableHead>
                          <TableHead>Nombre de la Cuenta</TableHead>
                          <TableHead className="text-right">Debe</TableHead>
                          <TableHead className="text-right">Haber</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {trialBalanceData.length > 0 ? (
                          trialBalanceData.map((item) => (
                            <TableRow key={item.codigo}>
                              <TableCell className="font-mono">{item.codigo}</TableCell>
                              <TableCell className="font-medium">{item.cuenta}</TableCell>
                              <TableCell className="text-right font-mono">
                                {formatCurrency(item.debe)}
                              </TableCell>
                              <TableCell className="text-right font-mono">
                                {formatCurrency(item.haber)}
                              </TableCell>
                            </TableRow>
                          ))
                        ) : (
                          <TableRow>
                            <TableCell
                              colSpan={4}
                              className="py-8 text-center text-sm text-muted-foreground"
                            >
                              No hay movimientos contables para generar el balance.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                      <TableFooter>
                        <TableRow className="bg-muted font-bold hover:bg-muted">
                          <TableCell colSpan={2}>SUMAS IGUALES</TableCell>
                          <TableCell className="text-right font-mono text-blue-600">
                            {formatCurrency(totalDebe)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-blue-600">
                            {formatCurrency(totalHaber)}
                          </TableCell>
                        </TableRow>
                      </TableFooter>
                    </Table>
                  </div>
                  <div className="mt-4">
                    {isBalanced ? (
                      <Alert className="rounded-[5px] border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300">
                        <CheckCircle2 className="h-4 w-4 text-green-600" />
                        <AlertTitle className="font-semibold">Balance Correcto</AlertTitle>
                        <AlertDescription>
                          La suma total del debe y del haber son iguales.
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <Alert variant="destructive" className="rounded-[5px]">
                        <TriangleAlert className="h-4 w-4" />
                        <AlertTitle className="font-semibold">Balance Incorrecto</AlertTitle>
                        <AlertDescription>
                          Hay una diferencia de {formatCurrency(Math.abs(diferencia))}. Revisa los asientos.
                        </AlertDescription>
                      </Alert>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
