'use client';

import {
  Search,
  Plus,
  Eye,
  Trash2,
  CalendarDays,
  ChevronRight,
  Printer,
  Book,
  RefreshCcw,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownLeft,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { LoadMore, PeriodBar, listParams, periodFor, type Period } from '@/components/period-list';
import { SidebarTrigger } from '@/components/ui/sidebar';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { diaDelDiario, moduloDelAsiento, textoBuscableDelAsiento } from '@/lib/libro-diario';
import { matchScore } from '@/lib/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AsientoDetalle, type JournalEntry } from './asiento-detalle';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { reverseJournalEntry } from '@/services/accounting-service';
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

const statusLabels: Record<JournalEntry['status'], string> = {
  POSTED: 'Publicado',
  DRAFT: 'Borrador',
  REVERSED: 'Revertido',
};


function getEntryTimestamp(asiento: JournalEntry) {
  const createdAt = asiento.createdAt;

  if (createdAt?.toDate) {
    return createdAt.toDate().getTime();
  }

  if (createdAt?.seconds) {
    return createdAt.seconds * 1000 + Math.floor((createdAt.nanoseconds ?? 0) / 1000000);
  }

  if (createdAt instanceof Date) {
    return createdAt.getTime();
  }

  if (typeof createdAt === 'string' || typeof createdAt === 'number') {
    const parsed = new Date(createdAt).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  return 0;
}

function compareEntriesNewestFirst(a: JournalEntry, b: JournalEntry) {
  const dateDiff = parseISO(`${b.date}T00:00:00`).getTime() - parseISO(`${a.date}T00:00:00`).getTime();
  if (dateDiff !== 0) return dateDiff;

  const createdAtDiff = getEntryTimestamp(b) - getEntryTimestamp(a);
  if (createdAtDiff !== 0) return createdAtDiff;

  return b.id.localeCompare(a.id);
}

export default function LibroDiarioPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  // O-27: fechas abiertas. Por defecto, solo la más reciente; al buscar, todas.
  const [abiertas, setAbiertas] = useState<Set<string> | 'primera' | 'todas'>('primera');
  // Ítem 48: el período lo filtra el servidor, en páginas de 50.
  const [period, setPeriod] = useState<Period>(() => periodFor('mes'));
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [numeroBuscado, setNumeroBuscado] = useState('');
  const [selectedAsiento, setSelectedAsiento] = useState<JournalEntry | null>(null);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [asientos, setAsientos] = useState<JournalEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  const loadEntries = useCallback(async () => {
    if (!userProfile?.activeCompanyId || !user) {
      setAsientos([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/entries?companyId=${encodeURIComponent(userProfile.activeCompanyId)}&${listParams(period, { numero: numeroBuscado })}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar el libro diario.');
      }
      setAsientos((result?.entries ?? []) as JournalEntry[]);
      setNextCursor(result?.nextCursor ?? null);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al cargar',
        description: error.message || 'No se pudo cargar el libro diario.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast, user, userProfile?.activeCompanyId, period, numeroBuscado]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  const loadMore = async () => {
    if (!userProfile?.activeCompanyId || !user || !nextCursor) return;
    setLoadingMore(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/entries?companyId=${encodeURIComponent(userProfile.activeCompanyId)}&${listParams(period, { cursor: nextCursor })}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudieron cargar más asientos.');
      setAsientos((current) => [...current, ...((result?.entries ?? []) as JournalEntry[])]);
      setNextCursor(result?.nextCursor ?? null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Libro diario', description: error?.message });
    } finally {
      setLoadingMore(false);
    }
  };

  const filteredAsientos = useMemo(() => {
    if (!asientos) return [];

    const consulta = searchTerm.trim();
    if (!consulta) return asientos;
    return asientos.filter((asiento) => matchScore(asiento.description, textoBuscableDelAsiento(asiento), consulta) > 0);
  }, [asientos, searchTerm]);

  const { totalAsientos, totalDebitos, totalCreditos, balance } = useMemo(() => {
    if (!filteredAsientos) return { totalAsientos: 0, totalDebitos: 0, totalCreditos: 0, balance: 0 };
    const postedAsientos = filteredAsientos.filter((a) => a.status === 'POSTED');
    const totalDebitos = postedAsientos.reduce((sum, a) => sum + a.totals.debe, 0);
    const totalCreditos = postedAsientos.reduce((sum, a) => sum + a.totals.haber, 0);
    return {
      totalAsientos: postedAsientos.length,
      totalDebitos,
      totalCreditos,
      balance: totalDebitos - totalCreditos,
    };
  }, [filteredAsientos]);

  const formatCurrency = (value: number) => {
    return value.toLocaleString('es-EC', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const handleReverseClick = async (entryId: string) => {
    if (!userProfile?.activeCompanyId) return;
    try {
      await reverseJournalEntry({ companyId: userProfile.activeCompanyId, entryId });
      toast({
        title: 'Asiento revertido',
        description: 'Se ha creado un nuevo asiento para revertir la transacción.',
      });
      await loadEntries();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al revertir',
        description: error.message || 'No se pudo revertir el asiento.',
      });
    }
  };

  const handleViewClick = async (asiento: JournalEntry) => {
    if (!userProfile?.activeCompanyId || !user) return;

    setSelectedAsiento(asiento);
    setIsViewModalOpen(true);
    setIsLoadingDetail(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/entries/${encodeURIComponent(asiento.id)}?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar el detalle del asiento.');
      }
      setSelectedAsiento((result?.entry ?? asiento) as JournalEntry);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al cargar detalle',
        description: error.message || 'No se pudo cargar el detalle del asiento.',
      });
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const formatDateHeader = (dateString: string) => {
    try {
      const date = parseISO(dateString);
      const formattedDate = format(date, "EEEE, dd 'de' MMMM 'de' yyyy", { locale: es });
      return formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1);
    } catch {
      return dateString;
    }
  };

  const groupedAsientos = useMemo(() => {
    if (!filteredAsientos) return {};
    return [...filteredAsientos]
      .sort(compareEntriesNewestFirst)
      .reduce((acc, asiento) => {
        const date = asiento.date;
        if (!acc[date]) {
          acc[date] = [];
        }
        acc[date].push(asiento);
        return acc;
      }, {} as Record<string, JournalEntry[]>);
  }, [filteredAsientos]);

  const sortedDates = Object.keys(groupedAsientos).sort(
    (a, b) => new Date(b).getTime() - new Date(a).getTime()
  );
  const estaAbierta = (date: string) =>
    abiertas === 'todas' || (abiertas === 'primera' ? date === sortedDates[0] : abiertas.has(date));
  const todasAbiertas = sortedDates.every(estaAbierta);
  const alternarFecha = (date: string, abrir: boolean) => {
    const next = new Set(sortedDates.filter(estaAbierta));
    if (abrir) next.add(date);
    else next.delete(date);
    setAbiertas(next);
  };
  // Las páginas llegan de la fecha más reciente a la más antigua: solo la última puede estar incompleta.
  const fechaIncompleta = nextCursor && asientos.length ? asientos[asientos.length - 1].date : null;

  return (
    <>
      <div className="flex h-full flex-col bg-background">
        <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
          <div className="flex items-center gap-4">
            <SidebarTrigger className="md:hidden" />
            <div className="flex flex-col">
              <h1 className="font-headline text-2xl font-semibold text-foreground">Libro Diario</h1>
              <p className="text-sm text-muted-foreground">
                Registro cronológico de todas las transacciones
              </p>
            </div>
          </div>
          <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
            <Link href="/libro-diario/nuevo">
              <Plus className="mr-2 h-4 w-4" />
              Nuevo Asiento
            </Link>
          </Button>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-6">
            <div className="flex flex-col items-center gap-4 md:flex-row">
              <div className="relative w-full flex-grow">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar por tercero, documento o descripción..."
                  className="w-full pl-10"
                  value={searchTerm}
                  onChange={(event) => {
                    setSearchTerm(event.target.value);
                    setAbiertas(event.target.value.trim() ? 'todas' : 'primera');
                  }}
                />
              </div>
            </div>
            <PeriodBar
              period={period}
              onChange={(next) => {
                setNumeroBuscado('');
                if (!searchTerm.trim()) setAbiertas('primera');
                setPeriod(next);
              }}
              options={['mes', '3m', 'anio', 'todo', 'custom']}
              numberLabel="Número de asiento"
              onNumberSearch={setNumeroBuscado}
            />
            {numeroBuscado ? (
              <p className="text-sm">
                Resultado de buscar el asiento <b>{numeroBuscado}</b>.{' '}
                <button type="button" className="text-blue-700 underline" onClick={() => setNumeroBuscado('')}>
                  Volver al período
                </button>
              </p>
            ) : null}
            {nextCursor ? (
              <p className="text-xs text-amber-700">Los totales son de los asientos cargados. Carga más para incluir todo el período.</p>
            ) : null}

            {totalAsientos > 0 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="rounded-[5px] border-blue-100 bg-blue-50/30">
                  <CardContent className="flex items-center justify-between p-4">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Total Asientos</p>
                      <p className="text-2xl font-bold">{totalAsientos}</p>
                    </div>
                    <CalendarDays className="h-8 w-8 text-muted-foreground" />
                  </CardContent>
                </Card>
                <Card className="rounded-[5px] border-red-100 bg-red-50/30">
                  <CardContent className="flex items-center justify-between p-4">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Total Débitos</p>
                      <p className="text-xl font-bold text-red-500">{formatCurrency(totalDebitos)} US$</p>
                    </div>
                    <ArrowUpRight className="h-6 w-6 text-red-500" />
                  </CardContent>
                </Card>
                <Card className="rounded-[5px] border-green-100 bg-green-50/30">
                  <CardContent className="flex items-center justify-between p-4">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Total Créditos</p>
                      <p className="text-xl font-bold text-green-500">{formatCurrency(totalCreditos)} US$</p>
                    </div>
                    <ArrowDownLeft className="h-6 w-6 text-green-500" />
                  </CardContent>
                </Card>
                <Card className="rounded-[5px] border-blue-100 bg-blue-50/30">
                  <CardContent className="flex items-center justify-between p-4">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Balance</p>
                      <p className={cn('text-xl font-bold', balance === 0 ? 'text-green-500' : 'text-red-500')}>
                        {balance === 0 ? 'Cuadrado' : 'Descuadrado'}
                      </p>
                    </div>
                    <CheckCircle2
                      className={cn('h-8 w-8', balance === 0 ? 'text-green-500' : 'text-red-500')}
                    />
                  </CardContent>
                </Card>
              </div>
            )}

            {isLoading && <p>Cargando asientos...</p>}

            {!isLoading && sortedDates.length > 0 ? (
              <TooltipProvider>
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setAbiertas(todasAbiertas ? new Set<string>() : 'todas')}
                    >
                      {todasAbiertas ? 'Contraer todo' : 'Expandir todo'}
                    </Button>
                  </div>
                {sortedDates.map((date) => {
                  const dia = diaDelDiario(groupedAsientos[date]);
                  const incompleta = date === fechaIncompleta;
                  return (
                  <Collapsible
                    key={date}
                    open={estaAbierta(date)}
                    onOpenChange={(open) => alternarFecha(date, open)}
                    className="overflow-hidden rounded-[5px] border border-blue-100 bg-card shadow-sm"
                  >
                    <CollapsibleTrigger className="group flex min-h-12 w-full flex-wrap items-center gap-x-3 gap-y-1 bg-blue-50 px-4 py-2.5 text-left text-sm hover:bg-blue-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e61f0]">
                      <ChevronRight
                        aria-hidden
                        className="h-4 w-4 shrink-0 text-[#1e61f0] transition-transform duration-200 group-data-[state=open]:rotate-90 motion-reduce:transition-none"
                      />
                      <span className="min-w-52 flex-1 font-semibold">{formatDateHeader(date)}</span>
                      {dia.borradores > 0 && (
                        <Badge variant="outline" className="border-yellow-300 bg-yellow-100 font-normal text-yellow-800">
                          {dia.borradores} {dia.borradores === 1 ? 'borrador' : 'borradores'}
                        </Badge>
                      )}
                      {dia.descuadrados > 0 && (
                        <Badge variant="outline" className="border-red-300 bg-red-100 font-normal text-red-800">
                          {dia.descuadrados} {dia.descuadrados === 1 ? 'descuadrado' : 'descuadrados'}
                        </Badge>
                      )}
                      <span className="text-muted-foreground">
                        {dia.cantidad} {dia.cantidad === 1 ? 'asiento' : 'asientos'}
                        {incompleta ? (dia.cantidad === 1 ? ' cargado' : ' cargados') : ''}
                      </span>
                      <span className="min-w-24 text-right font-semibold tabular-nums">{formatCurrency(dia.total)}</span>
                    </CollapsibleTrigger>

                    <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down motion-reduce:animate-none">
                    {groupedAsientos[date].map((asiento) => (
                      <div key={asiento.id} className="border-t border-blue-100 px-4 py-3">
                          <div className="flex items-center justify-between gap-4">
                            <div className="min-w-0 flex-grow space-y-1.5">
                              <h3 className="break-words font-semibold">{asiento.description || 'Asiento sin descripción'}</h3>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="secondary" className="font-normal">{moduloDelAsiento(asiento.ref?.module)}</Badge>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'font-normal',
                                    asiento.status === 'POSTED' && 'border-green-300 bg-green-100 text-green-800',
                                    asiento.status === 'DRAFT' && 'border-yellow-300 bg-yellow-100 text-yellow-800',
                                    asiento.status === 'REVERSED' && 'border-red-300 bg-red-100 text-red-800'
                                  )}
                                >
                                  {statusLabels[asiento.status]}
                                </Badge>
                              </div>
                            </div>
                            <span className="shrink-0 tabular-nums">{formatCurrency(asiento.totals.debe)}</span>
                            <div className="flex items-center gap-1">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-[#1e61f0] hover:text-[#1e61f0]"
                                    aria-label={`Visualizar ${asiento.description}`}
                                    onClick={() => handleViewClick(asiento)}
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>Visualizar</p>
                                </TooltipContent>
                              </Tooltip>

                              {asiento.status === 'POSTED' && (
                                <AlertDialog>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <AlertDialogTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8 text-orange-500 hover:text-orange-600"
                                          aria-label={`Reversar ${asiento.description}`}
                                        >
                                          <RefreshCcw className="h-4 w-4" />
                                        </Button>
                                      </AlertDialogTrigger>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p>Reversar</p>
                                    </TooltipContent>
                                  </Tooltip>
                                  <AlertDialogContent>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>¿Confirmas la reversión?</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Esta acción no se puede deshacer. Se creará un nuevo asiento contable que anula este.
                                        El asiento original se marcará como &apos;Revertido&apos;.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => handleReverseClick(asiento.id)}>
                                        Confirmar
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              )}
                            </div>
                          </div>
                      </div>
                    ))}
                    </CollapsibleContent>
                  </Collapsible>
                  );
                })}
                </div>
              </TooltipProvider>
            ) : (
              <Card className="rounded-[5px]">
                <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                  <Book className="h-12 w-12 text-muted-foreground" />
                  {asientos &&
                  asientos.length > 0 &&
                  searchTerm.trim() ? (
                    <>
                      <h3 className="text-xl font-semibold text-foreground">
                        No hay resultados para los filtros aplicados
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Ajusta el texto de búsqueda o el período para encontrar
                        el asiento que necesitas.
                      </p>
                      <Button
                        variant="outline"
                        className="rounded-[3px]"
                        onClick={() => {
                          setSearchTerm('');
                          setAbiertas('primera');
                        }}
                      >
                        Limpiar filtros
                      </Button>
                    </>
                  ) : (
                    <>
                      <h3 className="text-xl font-semibold text-foreground">No hay asientos en este período</h3>
                      <p className="text-sm text-muted-foreground">
                        Elige otro período arriba o registra un asiento nuevo.
                      </p>
                      <Button asChild className="rounded-[3px]">
                        <Link href="/libro-diario/nuevo">
                          <Plus className="mr-2 h-4 w-4" />
                          Crear Primer Asiento
                        </Link>
                      </Button>
                    </>
                  )}
                </CardContent>
              </Card>
            )}
            {!isLoading && !numeroBuscado && asientos.length > 0 ? (
              <LoadMore count={asientos.length} period={period} hasMore={Boolean(nextCursor)} loading={loadingMore} onClick={() => void loadMore()} />
            ) : null}
          </div>
        </main>
      </div>

      {selectedAsiento && (
        <Dialog open={isViewModalOpen} onOpenChange={setIsViewModalOpen}>
          <DialogContent className="max-w-3xl p-0">
            <DialogHeader className="p-6 pb-0">
              <DialogTitle>Detalle del Asiento</DialogTitle>
            </DialogHeader>
            {isLoadingDetail ? (
              <div className="space-y-4 p-6">
                <div className="h-6 w-44 animate-pulse rounded bg-muted" />
                <div className="h-40 animate-pulse rounded bg-muted" />
              </div>
            ) : (
              <AsientoDetalle asiento={selectedAsiento} />
            )}
            <DialogFooter className="gap-2 border-t p-4 sm:justify-end">
              <Button variant="outline" asChild className="rounded-[3px]" disabled>
                <span className="cursor-not-allowed">
                  <Trash2 className="mr-2 h-4 w-4" /> Eliminar
                </span>
              </Button>
              <Button className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
                <Printer className="mr-2 h-4 w-4" /> Imprimir
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

