'use client';

import { LoadMore, legacyPeriod, listParams } from '@/components/period-list';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FileMinus, Plus, Search, MoreVertical, Trash2, FileText, AlertCircle, Send, FileDown, FileCode2, Mail, Loader2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  endOfDay,
  endOfMonth,
  endOfYear,
  format,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfYear,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { useToast } from '@/hooks/use-toast';
import { Skeleton } from '@/components/ui/skeleton';
import type { DateRange } from 'react-day-picker';

interface NotaCredito {
  id: string;
  numero: string;
  fecha: Date;
  clienteNombre: string;
  concepto: string;
  total: number;
  estado: 'borrador' | 'emitida' | 'anulada';
  estadoSRI: string;
  facturaNumero: string | null;
  clienteEmail: string | null;
  sriMensajes: string[];
  sriProximoReintento: string | null;
  correo: { estado: string; destinatario: string; detalle: string | null } | null;
  accountingStatus: string | null;
}

type PeriodFilter = 'ALL' | 'TODAY' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';

export default function NotasCreditoPage() {
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const [notas, setNotas] = useState<NotaCredito[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterEstado, setFilterEstado] = useState<string>('todos');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('THIS_MONTH');
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  // Ítem 48: el período elegido lo filtra el servidor, en páginas de 50.
  const period = useMemo(() => legacyPeriod(periodFilter, customRange), [periodFilter, customRange]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [isPeriodPopoverOpen, setIsPeriodPopoverOpen] = useState(false);
  const [trabajando, setTrabajando] = useState<string | null>(null);

  const loadNotas = useCallback(async () => {
    if (!userProfile?.activeCompanyId) return;
    if (!user) {
      setNotas([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/notas-credito/list?companyId=${encodeURIComponent(userProfile.activeCompanyId)}&${listParams(period)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cargar las notas de credito');
      }

      const notasData = ((result?.notas ?? []) as Array<Omit<NotaCredito, 'fecha'> & { fecha: string }>).map((nota) => ({
        ...nota,
        fecha: new Date(nota.fecha || Date.now()),
      })) as NotaCredito[];

      notasData.sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
      setNotas(notasData);
      setNextCursor(result?.nextCursor ?? null);
    } catch (error) {
      console.error('Error cargando notas de crédito:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudieron cargar las notas de crédito',
      });
    } finally {
      setLoading(false);
    }
  }, [toast, user, userProfile?.activeCompanyId, period]);

  const loadMore = async () => {
    if (!userProfile?.activeCompanyId || !user || !nextCursor) return;
    setLoadingMore(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/notas-credito/list?companyId=${encodeURIComponent(userProfile.activeCompanyId)}&${listParams(period, { cursor: nextCursor })}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudieron cargar más notas.');
      const more = ((result?.notas ?? []) as Array<Omit<NotaCredito, 'fecha'> & { fecha: string }>).map((nota) => ({
        ...nota,
        fecha: new Date(nota.fecha || Date.now()),
      })) as NotaCredito[];
      setNotas((current) => [...current, ...more]);
      setNextCursor(result?.nextCursor ?? null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Notas de crédito', description: error?.message });
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadNotas();
    }
  }, [loadNotas, userProfile?.activeCompanyId]);

  const handleDelete = async (id: string) => {
    if (!userProfile?.activeCompanyId || !user) return;
    if (!confirm('¿Está seguro de eliminar esta nota de crédito?')) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/notas-credito/${id}/delete`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ companyId: userProfile.activeCompanyId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo eliminar la nota de credito');
      toast({
        title: 'Éxito',
        description: 'Nota de crédito eliminada correctamente',
      });
      loadNotas();
    } catch (error) {
      console.error('Error eliminando nota:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'No se pudo eliminar la nota de crédito',
      });
    }
  };

  const companyId = userProfile?.activeCompanyId;

  const emitir = async (nota: NotaCredito) => {
    if (!companyId || !user) return;
    setTrabajando(nota.id);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/notas-credito/${nota.id}/emitir`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const detalle = Array.isArray(result?.mensajes) && result.mensajes.length ? `\n${result.mensajes.join('\n')}` : '';
        throw new Error(`${result?.error || 'No se pudo emitir la nota de crédito.'}${detalle}`);
      }
      toast({
        title: 'Nota de crédito autorizada',
        description:
          `${result.numero} · Estado SRI: ${result.estadoSRI}.` +
          (result.contabilizada ? ' Asiento contable generado.' : ' Revisa la contabilización.') +
          (result.correo?.status === 'sent' ? ' RIDE y XML enviados al cliente.' : ''),
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al emitir',
        description: <span className="whitespace-pre-line">{error.message}</span>,
        duration: 20000,
      });
    } finally {
      setTrabajando(null);
      await loadNotas();
    }
  };

  const descargar = async (nota: NotaCredito, tipo: 'ride' | 'xml') => {
    if (!companyId || !user) return;
    setTrabajando(nota.id);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/notas-credito/${nota.id}/${tipo}?companyId=${encodeURIComponent(companyId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || 'No se pudo descargar el comprobante.');
      }
      const url = URL.createObjectURL(await response.blob());
      if (tipo === 'ride') {
        window.open(url, '_blank', 'noopener');
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `nota-credito-${nota.numero}.xml`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    } finally {
      setTrabajando(null);
    }
  };

  const enviarCorreo = async (nota: NotaCredito) => {
    if (!companyId || !user) return;
    const destino = window.prompt('Enviar RIDE y XML a:', nota.correo?.destinatario || nota.clienteEmail || '');
    if (!destino) return;
    setTrabajando(nota.id);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/notas-credito/${nota.id}/enviar-correo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, to: destino.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo enviar el correo.');
      toast({ title: 'Nota de crédito enviada', description: `RIDE y XML enviados a ${destino.trim()}.` });
      await loadNotas();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se envió', description: error.message });
    } finally {
      setTrabajando(null);
    }
  };

  const sriBadge = (nota: NotaCredito) => {
    const estado = String(nota.estadoSRI || 'No enviado').toUpperCase();
    const clase =
      estado === 'AUTORIZADO'
        ? 'bg-green-100 text-green-800'
        : ['DEVUELTA', 'NO AUTORIZADO', 'RECHAZADA'].includes(estado)
          ? 'bg-red-100 text-red-700'
          : estado === 'NO ENVIADO'
            ? 'bg-gray-100 text-gray-700'
            : 'bg-amber-100 text-amber-800';
    return (
      <div>
        <Badge className={clase}>{nota.estadoSRI || 'No enviado'}</Badge>
        {nota.sriProximoReintento && (
          <p className="mt-1 text-xs text-muted-foreground">
            Reintento automático{' '}
            {new Date(nota.sriProximoReintento).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' })}
          </p>
        )}
      </div>
    );
  };

  const getEstadoBadge = (estado: string) => {
    const variants = {
      borrador: 'bg-gray-100 text-gray-700',
      emitida: 'bg-green-100 text-green-700',
      anulada: 'bg-red-100 text-red-700',
    };

    const labels = {
      borrador: 'Borrador',
      emitida: 'Emitida',
      anulada: 'Anulada',
    };

    return <Badge className={variants[estado as keyof typeof variants] || ''}>{labels[estado as keyof typeof labels] || estado}</Badge>;
  };

  const filteredNotas = useMemo(() => {
    const term = searchTerm.toLowerCase();
    const now = new Date();

    return notas.filter((nota) => {
      const matchesSearch =
        nota.numero.toLowerCase().includes(term) ||
        nota.clienteNombre.toLowerCase().includes(term) ||
        nota.concepto.toLowerCase().includes(term) ||
        String(nota.facturaNumero || '').toLowerCase().includes(term);

      const matchesEstado = filterEstado === 'todos' || nota.estado === filterEstado;
      const matchesPeriod = (() => {
        switch (periodFilter) {
          case 'TODAY':
            return isWithinInterval(nota.fecha, { start: startOfDay(now), end: endOfDay(now) });
          case 'THIS_MONTH':
            return isWithinInterval(nota.fecha, { start: startOfMonth(now), end: endOfMonth(now) });
          case 'THIS_YEAR':
            return isWithinInterval(nota.fecha, { start: startOfYear(now), end: endOfYear(now) });
          case 'CUSTOM':
            if (!customRange?.from) return true;
            return isWithinInterval(nota.fecha, {
              start: startOfDay(customRange.from),
              end: endOfDay(customRange.to ?? customRange.from),
            });
          case 'ALL':
          default:
            return true;
        }
      })();

      return matchesSearch && matchesEstado && matchesPeriod;
    });
  }, [notas, searchTerm, filterEstado, periodFilter, customRange]);

  const stats = useMemo(
    () => ({
      total: filteredNotas.length,
      emitidas: filteredNotas.filter((n) => n.estado === 'emitida').length,
      borradores: filteredNotas.filter((n) => n.estado === 'borrador').length,
      totalMonto: filteredNotas
        .filter((n) => n.estado === 'emitida')
        .reduce((sum, n) => sum + n.total, 0),
    }),
    [filteredNotas]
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
          return `${format(customRange.from, 'dd/MM/yyyy')} - ${format(customRange.to, 'dd/MM/yyyy')}`;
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

  if (!userProfile?.activeCompanyId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Card className="w-96">
          <CardHeader>
            <AlertCircle className="mx-auto mb-4 h-12 w-12 text-yellow-500" />
            <CardTitle className="text-center">No hay empresa activa</CardTitle>
            <CardDescription className="text-center">
              Selecciona una empresa para gestionar notas de crédito
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col space-y-6 p-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <FileMinus className="h-8 w-8 text-primary" />
            Notas de Crédito
          </h1>
          <p className="mt-1 text-muted-foreground">Gestiona las notas de crédito y devoluciones</p>
        </div>
        <Button onClick={() => router.push('/notas-credito/nueva')} className="bg-gradient-to-r from-blue-600 to-blue-700">
          <Plus className="mr-2 h-4 w-4" />
          Nueva Nota de Crédito
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Notas</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Emitidas</CardTitle>
            <FileMinus className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{stats.emitidas}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Borradores</CardTitle>
            <FileText className="h-4 w-4 text-gray-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-gray-600">{stats.borradores}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Monto Total</CardTitle>
            <FileMinus className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">${stats.totalMonto.toFixed(2)}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-4 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por número, cliente o concepto..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex gap-2">
              <Button variant={filterEstado === 'todos' ? 'default' : 'outline'} onClick={() => setFilterEstado('todos')}>
                Todos
              </Button>
              <Button variant={filterEstado === 'emitida' ? 'default' : 'outline'} onClick={() => setFilterEstado('emitida')}>
                Emitidas
              </Button>
              <Button variant={filterEstado === 'borrador' ? 'default' : 'outline'} onClick={() => setFilterEstado('borrador')}>
                Borradores
              </Button>
            </div>
            <div className="w-full md:max-w-xs">
              <Popover open={isPeriodPopoverOpen} onOpenChange={setIsPeriodPopoverOpen}>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="w-full justify-between">
                    {periodLabel}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-[340px] space-y-3 p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant={periodFilter === 'ALL' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('ALL'); setIsPeriodPopoverOpen(false); }}>Todos</Button>
                    <Button variant={periodFilter === 'TODAY' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('TODAY'); setIsPeriodPopoverOpen(false); }}>Hoy</Button>
                    <Button variant={periodFilter === 'THIS_MONTH' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('THIS_MONTH'); setIsPeriodPopoverOpen(false); }}>Este mes</Button>
                    <Button variant={periodFilter === 'THIS_YEAR' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('THIS_YEAR'); setIsPeriodPopoverOpen(false); }}>Este año</Button>
                  </div>
                  <div className="rounded-[5px] border p-3">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium">Rango personalizado</p>
                        <p className="text-xs text-muted-foreground">Selecciona fecha inicial y final.</p>
                      </div>
                      {customRange?.from && (
                        <Button variant="ghost" size="sm" onClick={() => { setCustomRange(undefined); setPeriodFilter('THIS_MONTH'); }}>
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
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div className="space-y-4">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filteredNotas.length === 0 ? (
            <div className="py-12 text-center">
              <FileMinus className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
              {notas.length > 0 ? (
                <>
                  <h3 className="mb-2 text-lg font-semibold">No hay resultados para los filtros aplicados</h3>
                  <p className="mb-4 text-muted-foreground">
                    Ajusta la búsqueda, el estado o el período para encontrar notas de crédito.
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearchTerm('');
                      setFilterEstado('todos');
                      setPeriodFilter('THIS_MONTH');
                      setCustomRange(undefined);
                    }}
                  >
                    Limpiar filtros
                  </Button>
                </>
              ) : (
                <>
                  <h3 className="mb-2 text-lg font-semibold">No hay notas de crédito</h3>
                  <p className="mb-4 text-muted-foreground">Comienza creando tu primera nota de crédito</p>
                  <Button onClick={() => router.push('/notas-credito/nueva')}>
                    <Plus className="mr-2 h-4 w-4" />
                    Nueva Nota de Crédito
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Factura</TableHead>
                    <TableHead>Concepto</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>SRI</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredNotas.map((nota) => (
                    <TableRow key={nota.id}>
                      <TableCell className="font-medium">{nota.numero}</TableCell>
                      <TableCell>{format(nota.fecha, 'dd/MM/yyyy', { locale: es })}</TableCell>
                      <TableCell>{nota.clienteNombre}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{nota.facturaNumero || '—'}</TableCell>
                      <TableCell className="max-w-xs truncate">{nota.concepto}</TableCell>
                      <TableCell className="text-right font-semibold">${nota.total.toFixed(2)}</TableCell>
                      <TableCell>{getEstadoBadge(nota.estado)}</TableCell>
                      <TableCell>{sriBadge(nota)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {String(nota.estadoSRI || '').toUpperCase() !== 'AUTORIZADO' && (
                            <Button size="sm" variant="outline" disabled={trabajando === nota.id || !nota.facturaNumero} onClick={() => emitir(nota)}
                              title={nota.facturaNumero ? undefined : 'Nota antigua sin factura ligada: créala de nuevo eligiendo la factura.'}>
                              {trabajando === nota.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                              Emitir SRI
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label="Más acciones">
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {String(nota.estadoSRI || '').toUpperCase() === 'AUTORIZADO' ? (
                                <>
                                  <DropdownMenuItem onClick={() => descargar(nota, 'ride')}>
                                    <FileDown className="mr-2 h-4 w-4" />
                                    Ver RIDE (PDF)
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => descargar(nota, 'xml')}>
                                    <FileCode2 className="mr-2 h-4 w-4" />
                                    Descargar XML autorizado
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => enviarCorreo(nota)}>
                                    <Mail className="mr-2 h-4 w-4" />
                                    {nota.correo?.estado === 'enviado' ? 'Reenviar por correo' : 'Enviar por correo'}
                                  </DropdownMenuItem>
                                </>
                              ) : (
                                <DropdownMenuItem onClick={() => handleDelete(nota.id)} className="text-red-600">
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Eliminar
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {!loading && notas.length > 0 ? (
            <LoadMore count={notas.length} period={period} hasMore={Boolean(nextCursor)} loading={loadingMore} onClick={() => void loadMore()} />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
