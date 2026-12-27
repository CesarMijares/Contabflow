'use client';

import { fechaDeValor } from '@/lib/fecha-ecuador';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookLock, CalendarClock, CheckCircle2, Lock, RotateCcw } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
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
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useCompanyAccess } from '@/hooks/use-company-access';
import { cn } from '@/lib/utils';
import { CierreEjercicio } from './_components/cierre-ejercicio';

type ClosedPeriod = {
  id: string;
  year?: number;
  month?: number;
  periodId?: string;
  startDate?: string;
  endDate?: string;
  status?: string;
  closedAt?: unknown;
  closedBy?: string;
};

type JournalEntry = {
  id: string;
  date?: string;
  status?: string;
};

type PeriodRow = {
  id: string;
  year: number;
  month: number;
  monthName: string;
  startDate: string;
  endDate: string;
  isClosed: boolean;
  entriesCount: number;
  closedPeriod?: ClosedPeriod;
};

const monthFormatter = new Intl.DateTimeFormat('es-EC', { month: 'long' });

function formatInputDate(date: Date) {
  return fechaDeValor(date) ?? '';
}

function formatDisplayDate(value: string) {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

function formatPeriodId(year: number, monthIndex: number) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function buildRecentPeriods(months = 12) {
  const now = new Date();
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const year = date.getFullYear();
    const month = date.getMonth();
    const start = new Date(year, month, 1);
    const end = new Date(year, month + 1, 0);

    return {
      id: formatPeriodId(year, month),
      year,
      month: month + 1,
      monthName: monthFormatter.format(start),
      startDate: formatInputDate(start),
      endDate: formatInputDate(end),
    };
  });
}

export default function PeriodosPage() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const { role } = useCompanyAccess();
  const [submittingPeriodId, setSubmittingPeriodId] = useState<string | null>(null);
  const [motivoReapertura, setMotivoReapertura] = useState('');
  const [closedPeriods, setClosedPeriods] = useState<ClosedPeriod[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const activeCompanyId = userProfile?.activeCompanyId ?? '';
  const canManagePeriods = ['owner', 'admin', 'accountant'].includes(role ?? '');

  const loadPeriods = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setClosedPeriods([]);
      setJournalEntries([]);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/periodos?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cargar los periodos.');
      }
      setClosedPeriods((result?.closedPeriods ?? []) as ClosedPeriod[]);
      setJournalEntries((result?.journalEntries ?? []) as JournalEntry[]);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudieron cargar los periodos',
        description: error.message || 'Verifica tus permisos y vuelve a intentarlo.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [activeCompanyId, toast, user]);

  useEffect(() => {
    void loadPeriods();
  }, [loadPeriods]);

  const periodRows = useMemo<PeriodRow[]>(() => {
    const closedMap = new Map((closedPeriods ?? []).map((period) => [period.id, period]));
    const entriesByPeriod = new Map<string, number>();

    (journalEntries ?? []).forEach((entry) => {
      if (!entry.date || entry.status === 'DRAFT') return;
      const periodId = entry.date.slice(0, 7);
      entriesByPeriod.set(periodId, (entriesByPeriod.get(periodId) ?? 0) + 1);
    });

    return buildRecentPeriods(12).map((period) => {
      const closedPeriod = closedMap.get(period.id);
      return {
        ...period,
        isClosed: Boolean(closedPeriod),
        entriesCount: entriesByPeriod.get(period.id) ?? 0,
        closedPeriod,
      };
    });
  }, [closedPeriods, journalEntries]);

  const currentPeriod = periodRows[0];
  const currentYear = new Date().getFullYear();
  const currentYearRows = periodRows.filter((period) => period.year === currentYear);
  const closedCurrentYearCount = currentYearRows.filter((period) => period.isClosed).length;
  const canCloseYear = currentYearRows.length === 12 && closedCurrentYearCount === 12;
  const closePeriod = async (period: PeriodRow) => {
    if (!activeCompanyId || !user || !canManagePeriods) return;

    setSubmittingPeriodId(period.id);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/periodos/close', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          periodId: period.id,
          year: period.year,
          month: period.month,
          startDate: period.startDate,
          endDate: period.endDate,
          entriesCount: period.entriesCount,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo cerrar el periodo');
      toast({
        title: 'Periodo cerrado',
        description: `El periodo ${period.id} quedo bloqueado para nuevos asientos.`,
      });
      await loadPeriods();
    } catch (error: any) {
      console.error('Error closing period:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo cerrar el periodo',
        description: error.message || 'Verifica tus permisos y vuelve a intentarlo.',
      });
    } finally {
      setSubmittingPeriodId(null);
    }
  };

  const reopenPeriod = async (period: PeriodRow, motivoOverride?: string) => {
    if (!activeCompanyId || !user || !canManagePeriods) return;

    setSubmittingPeriodId(period.id);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/periodos/reopen', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ companyId: activeCompanyId, periodId: period.id, motivo: (motivoOverride ?? motivoReapertura).trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo reabrir el periodo');
      toast({
        title: 'Periodo reabierto',
        description: `El periodo ${period.id} vuelve a aceptar movimientos contables.`,
      });
      await loadPeriods();
    } catch (error: any) {
      console.error('Error reopening period:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo reabrir el periodo',
        description: error.message || 'Verifica tus permisos y vuelve a intentarlo.',
      });
    } finally {
      setSubmittingPeriodId(null);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Periodos Contables
            </h1>
            <p className="text-sm text-muted-foreground">
              Controla cierres mensuales y bloqueo de registros contables.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Periodo actual</p>
                  <p className="text-xl font-bold capitalize">
                    {currentPeriod ? `${currentPeriod.monthName} ${currentPeriod.year}` : '-'}
                  </p>
                </div>
                <CalendarClock className="h-7 w-7 text-primary" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Cerrados visibles</p>
                  <p className="text-xl font-bold">{periodRows.filter((period) => period.isClosed).length}</p>
                </div>
                <Lock className="h-7 w-7 text-emerald-600" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Abiertos visibles</p>
                  <p className="text-xl font-bold">{periodRows.filter((period) => !period.isClosed).length}</p>
                </div>
                <CheckCircle2 className="h-7 w-7 text-blue-600" />
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-[5px]">
            <CardHeader>
              <CardTitle className="font-headline text-xl">Cierre de Periodo</CardTitle>
              <CardDescription>
                Al cerrar un mes, el sistema bloquea nuevos asientos con fecha dentro de ese periodo.
              </CardDescription>
              {!canManagePeriods && (
                <p className="text-sm font-medium text-amber-700">
                  Tu rol permite consultar periodos, pero no cerrarlos ni reabrirlos.
                </p>
              )}
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : currentPeriod ? (
                <div className="flex flex-col items-start gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4">
                    <div className="hidden h-12 w-12 items-center justify-center rounded-lg bg-primary/10 sm:flex">
                      <CalendarClock className="h-6 w-6 text-primary" />
                    </div>
                    <div>
                      <p className="font-semibold text-foreground">
                        {currentPeriod.isClosed ? 'Periodo actual cerrado' : 'Periodo actual abierto'}
                      </p>
                      <p className="text-2xl font-bold capitalize text-primary">
                        {currentPeriod.monthName} {currentPeriod.year}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatDisplayDate(currentPeriod.startDate)} - {formatDisplayDate(currentPeriod.endDate)}
                      </p>
                    </div>
                  </div>

                  {currentPeriod.isClosed ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          className="w-full sm:w-auto"
                          disabled={!canManagePeriods || submittingPeriodId === currentPeriod.id}
                        >
                          <RotateCcw className="mr-2 h-4 w-4" />
                          Reabrir periodo
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Reabrir periodo actual</AlertDialogTitle>
                          <AlertDialogDescription>
                            El periodo {currentPeriod.id} volvera a aceptar movimientos contables. Usa esta accion solo si necesitas corregir registros.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <div className="space-y-2">
                          <Label htmlFor="motivo-reapertura">Motivo de la reapertura (obligatorio, queda en auditoría)</Label>
                          <Input id="motivo-reapertura" value={motivoReapertura} onChange={(e) => setMotivoReapertura(e.target.value)} placeholder="Ej.: corregir asiento de compras de diciembre" />
                        </div>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction disabled={motivoReapertura.trim().length < 5} onClick={() => void reopenPeriod(currentPeriod)}>
                            Confirmar reapertura
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          className="w-full sm:w-auto"
                          disabled={!canManagePeriods || submittingPeriodId === currentPeriod.id}
                        >
                          <Lock className="mr-2 h-4 w-4" />
                          Cerrar periodo
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Confirmar cierre del periodo</AlertDialogTitle>
                          <AlertDialogDescription>
                            Una vez cerrado el periodo {currentPeriod.id}, no se podran registrar ni publicar asientos con fecha dentro de ese mes.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => void closePeriod(currentPeriod)}>
                            Confirmar cierre
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-center p-8 text-center">
                  <p className="text-muted-foreground">No hay periodos disponibles.</p>
                </div>
              )}
            </CardContent>
            <CardFooter className="flex-col items-start gap-4 border-t p-6 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="font-semibold">Cierre Anual</h3>
                <p className="text-sm text-muted-foreground">
                  Disponible cuando los 12 meses del anio fiscal estan cerrados.
                </p>
              </div>
              <Button variant="outline" disabled={!canManagePeriods || !canCloseYear}>
                <BookLock className="mr-2 h-4 w-4" />
                Cierre Anual {currentYear}
              </Button>
            </CardFooter>
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader>
              <CardTitle className="font-headline text-xl">Historial de Periodos</CardTitle>
              <CardDescription>Ultimos 12 meses segun la empresa activa.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Periodo</TableHead>
                      <TableHead>Desde</TableHead>
                      <TableHead>Hasta</TableHead>
                      <TableHead className="text-right">Asientos</TableHead>
                      <TableHead className="text-right">Estado</TableHead>
                      <TableHead className="text-right">Accion</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      Array.from({ length: 5 }).map((_, index) => (
                        <TableRow key={index}>
                          <TableCell colSpan={6}>
                            <Skeleton className="h-8 w-full" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      periodRows.map((period) => (
                        <TableRow key={period.id}>
                          <TableCell className="font-medium capitalize">
                            {period.monthName} {period.year}
                            <div className="text-xs text-muted-foreground">{period.id}</div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatDisplayDate(period.startDate)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatDisplayDate(period.endDate)}
                          </TableCell>
                          <TableCell className="text-right">{period.entriesCount}</TableCell>
                          <TableCell className="text-right">
                            <Badge
                              className={cn(
                                'rounded-[5px]',
                                period.isClosed
                                  ? 'border-gray-200 bg-gray-100 text-gray-700'
                                  : 'border-green-200 bg-green-100 text-green-800'
                              )}
                            >
                              {period.isClosed ? (
                                <Lock className="mr-1.5 h-3 w-3" />
                              ) : (
                                <CheckCircle2 className="mr-1.5 h-3 w-3 text-green-600" />
                              )}
                              {period.isClosed ? 'Cerrado' : 'Abierto'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {period.isClosed ? (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={!canManagePeriods || submittingPeriodId === period.id}
                                onClick={() => {
                                  const motivo = window.prompt(`Motivo para reabrir el periodo ${period.id} (obligatorio, queda en auditoría):`) || '';
                                  if (motivo.trim().length < 5) return;
                                  setMotivoReapertura(motivo.trim());
                                  void reopenPeriod(period, motivo.trim());
                                }}
                              >
                                Reabrir
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                disabled={!canManagePeriods || submittingPeriodId === period.id}
                                onClick={() => void closePeriod(period)}
                              >
                                Cerrar
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <CierreEjercicio />
        </div>
      </main>
    </div>
  );
}
