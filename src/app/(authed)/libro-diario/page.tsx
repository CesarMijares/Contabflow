'use client';

import {
  Search,
  ChevronDown,
  Plus,
  Eye,
  Trash2,
  CalendarDays,
  FileText,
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
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SidebarTrigger } from '@/components/ui/sidebar';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AsientoDetalle, type JournalEntry } from './asiento-detalle';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  endOfDay,
  endOfMonth,
  endOfYear,
  format,
  isWithinInterval,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfYear,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { reverseJournalEntry } from '@/services/accounting-service';
import type { DateRange } from 'react-day-picker';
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

type PeriodFilter = 'ALL' | 'TODAY' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';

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
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('ALL');
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  const [isPeriodPopoverOpen, setIsPeriodPopoverOpen] = useState(false);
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
        `/api/accounting/entries?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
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
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al cargar',
        description: error.message || 'No se pudo cargar el libro diario.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast, user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  const filteredAsientos = useMemo(() => {
    if (!asientos) return [];

    const now = new Date();
    const normalizedSearch = searchTerm.trim().toLowerCase();

    return asientos.filter((asiento) => {
      const asientoDate = parseISO(`${asiento.date}T00:00:00`);
      const reference = asiento.ref?.operationId?.toLowerCase() ?? '';
      const referenceModule = asiento.ref?.module?.toLowerCase() ?? '';

      const matchesSearch =
        asiento.id.toLowerCase().includes(normalizedSearch) ||
        asiento.description.toLowerCase().includes(normalizedSearch) ||
        reference.includes(normalizedSearch) ||
        referenceModule.includes(normalizedSearch) ||
        normalizedSearch.length === 0;

      const matchesPeriod = (() => {
        switch (periodFilter) {
          case 'TODAY':
            return isWithinInterval(asientoDate, {
              start: startOfDay(now),
              end: endOfDay(now),
            });
          case 'THIS_MONTH':
            return isWithinInterval(asientoDate, {
              start: startOfMonth(now),
              end: endOfMonth(now),
            });
          case 'THIS_YEAR':
            return isWithinInterval(asientoDate, {
              start: startOfYear(now),
              end: endOfYear(now),
            });
          case 'CUSTOM': {
            if (!customRange?.from) return true;

            const rangeStart = startOfDay(customRange.from);
            const rangeEnd = endOfDay(customRange.to ?? customRange.from);

            return isWithinInterval(asientoDate, {
              start: rangeStart,
              end: rangeEnd,
            });
          }
          case 'ALL':
          default:
            return true;
        }
      })();

      return matchesSearch && matchesPeriod;
    });
  }, [asientos, searchTerm, periodFilter, customRange]);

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
    return value.toLocaleString('es-ES', {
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

  const periodLabel = useMemo(() => {
    switch (periodFilter) {
      case 'TODAY':
        return 'Hoy';
      case 'THIS_MONTH':
        return 'Este mes';
      case 'THIS_YEAR':
        return 'Este año';
      case 'CUSTOM':
        if (customRange?.from && customRange?.to) {
          return `${format(customRange.from, 'dd/MM/yyyy')} - ${format(
            customRange.to,
            'dd/MM/yyyy'
          )}`;
        }
        if (customRange?.from) {
          return format(customRange.from, 'dd/MM/yyyy');
        }
        return 'Rango personalizado';
      case 'ALL':
      default:
        return 'Todos los períodos';
    }
  }, [periodFilter, customRange]);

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
                  placeholder="Buscar por número, descripción o referencia..."
                  className="w-full pl-10"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                />
              </div>
              <div className="relative w-full md:max-w-xs">
                <Popover open={isPeriodPopoverOpen} onOpenChange={setIsPeriodPopoverOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className="w-full justify-between text-muted-foreground"
                    >
                      {periodLabel}
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-[340px] space-y-3 p-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant={periodFilter === 'ALL' ? 'default' : 'outline'}
                        className="rounded-[5px]"
                        onClick={() => {
                          setPeriodFilter('ALL');
                          setIsPeriodPopoverOpen(false);
                        }}
                      >
                        Todos
                      </Button>
                      <Button
                        variant={periodFilter === 'TODAY' ? 'default' : 'outline'}
                        className="rounded-[5px]"
                        onClick={() => {
                          setPeriodFilter('TODAY');
                          setIsPeriodPopoverOpen(false);
                        }}
                      >
                        Hoy
                      </Button>
                      <Button
                        variant={periodFilter === 'THIS_MONTH' ? 'default' : 'outline'}
                        className="rounded-[5px]"
                        onClick={() => {
                          setPeriodFilter('THIS_MONTH');
                          setIsPeriodPopoverOpen(false);
                        }}
                      >
                        Este mes
                      </Button>
                      <Button
                        variant={periodFilter === 'THIS_YEAR' ? 'default' : 'outline'}
                        className="rounded-[5px]"
                        onClick={() => {
                          setPeriodFilter('THIS_YEAR');
                          setIsPeriodPopoverOpen(false);
                        }}
                      >
                        Este año
                      </Button>
                    </div>

                    <div className="rounded-[5px] border p-3">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium">Rango personalizado</p>
                          <p className="text-xs text-muted-foreground">
                            Selecciona fecha inicial y final.
                          </p>
                        </div>
                        {customRange?.from && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 rounded-[5px] px-2"
                            onClick={() => {
                              setCustomRange(undefined);
                              setPeriodFilter('ALL');
                            }}
                          >
                            Limpiar
                          </Button>
                        )}
                      </div>
                      <Calendar
                        mode="range"
                        selected={customRange}
                        onSelect={(range) => {
                          setCustomRange(range);
                          setPeriodFilter('CUSTOM');
                        }}
                        numberOfMonths={1}
                        className="border-0 p-0 shadow-none"
                      />
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>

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
                {sortedDates.map((date) => (
                  <div key={date} className="space-y-4">
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground">
                        <CalendarDays className="h-4 w-4" />
                        <span>{formatDateHeader(date)}</span>
                      </div>
                      <div className="flex-grow border-t" />
                      <Badge variant="outline" className="font-normal">
                        {groupedAsientos[date].length}{' '}
                        {groupedAsientos[date].length === 1 ? 'asiento' : 'asientos'}
                      </Badge>
                    </div>

                    {groupedAsientos[date].map((asiento) => (
                      <Card key={asiento.id} className="overflow-hidden rounded-[5px] border-blue-100 shadow-sm">
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-grow space-y-1.5">
                              <div className="flex items-center gap-2">
                                <h3 className="text-lg font-semibold tracking-tight">{asiento.id}</h3>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    asiento.status === 'POSTED' && 'border-green-300 bg-green-100 text-green-800',
                                    asiento.status === 'DRAFT' && 'border-yellow-300 bg-yellow-100 text-yellow-800',
                                    asiento.status === 'REVERSED' && 'border-red-300 bg-red-100 text-red-800'
                                  )}
                                >
                                  {statusLabels[asiento.status]}
                                </Badge>
                              </div>
                              <p className="text-sm text-muted-foreground">{asiento.description}</p>
                              <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                                {asiento.ref?.operationId && (
                                  <div className="flex items-center gap-1.5">
                                    <FileText className="h-4 w-4" />
                                    <span>Ref: {asiento.ref.operationId}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-[#1e61f0] hover:text-[#1e61f0]"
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

                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>Eliminar (solo borradores)</p>
                                </TooltipContent>
                              </Tooltip>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                ))}
              </TooltipProvider>
            ) : (
              <Card className="rounded-[5px]">
                <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                  <Book className="h-12 w-12 text-muted-foreground" />
                  {asientos &&
                  asientos.length > 0 &&
                  (searchTerm.trim() ||
                    periodFilter !== 'ALL' ||
                    Boolean(customRange?.from)) ? (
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
                          setPeriodFilter('ALL');
                          setCustomRange(undefined);
                        }}
                      >
                        Limpiar filtros
                      </Button>
                    </>
                  ) : (
                    <>
                      <h3 className="text-xl font-semibold text-foreground">Tu libro diario está vacío</h3>
                      <p className="text-sm text-muted-foreground">
                        Empieza por registrar tu primera transacción contable.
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

