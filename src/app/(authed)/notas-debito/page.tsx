'use client';

import { LoadMore, PeriodBar, fetchInvoicesForNotes, listParams, periodFor, type Period } from '@/components/period-list';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileCode2, FileDown, FilePlus2, Loader2, Mail, MoreVertical, Plus, Search, Send, Trash2 } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';

type NotaDebito = {
  id: string;
  numero: string;
  fechaEmision: string;
  facturaId: string | null;
  facturaNumero: string | null;
  clienteNombre: string;
  clienteIdentificacion: string;
  clienteEmail: string | null;
  motivos: { razon: string; valor: number }[];
  total: number;
  estado: string;
  estadoSRI: string;
  sriProximoReintento: string | null;
  correo: { estado: string; destinatario: string; detalle: string | null } | null;
};

type FacturaAutorizada = { id: string; numero: string; clienteNombre: string; fechaEmision: string; total: number };

type MotivoForm = { id: string; reasonCode: string; razon: string; valor: string };

const MOTIVOS = [
  { value: 'intereses', label: 'Intereses por mora' },
  { value: 'costos_gastos', label: 'Costos o gastos adicionales' },
  { value: 'diferencia_precio', label: 'Diferencia de precio' },
  { value: 'recargo', label: 'Recargo' },
];
const TARIFAS_IVA = [15, 0, 5, 8, 12, 13, 14];

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(Number(value ?? 0));

const nuevoMotivo = (): MotivoForm => ({ id: crypto.randomUUID(), reasonCode: 'intereses', razon: '', valor: '' });

export default function NotasDebitoPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;
  const [notas, setNotas] = useState<NotaDebito[]>([]);
  const [facturas, setFacturas] = useState<FacturaAutorizada[]>([]);
  const [loading, setLoading] = useState(true);
  // Ítem 48: notas por período en páginas de 50.
  const [period, setPeriod] = useState<Period>(() => periodFor('3m'));
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [facturaId, setFacturaId] = useState('');
  const [fecha, setFecha] = useState(hoyEcuador());
  const [tarifaIva, setTarifaIva] = useState('15');
  const [motivos, setMotivos] = useState<MotivoForm[]>([nuevoMotivo()]);
  const [notasInternas, setNotasInternas] = useState('');

  const totales = useMemo(() => {
    const base = motivos.reduce((sum, m) => sum + Math.round((Number(m.valor) || 0) * 100), 0);
    const iva = Math.round((base * Number(tarifaIva)) / 100);
    return { base: base / 100, iva: iva / 100, total: (base + iva) / 100 };
  }, [motivos, tarifaIva]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const token = await user!.getIdToken();
      return fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
    },
    [user]
  );

  const loadData = useCallback(async () => {
    if (!companyId || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [notasRes, listaFacturas] = await Promise.all([
        authFetch(`/api/notas-debito?companyId=${encodeURIComponent(companyId)}&${listParams(period)}`),
        user.getIdToken().then((token) => fetchInvoicesForNotes(companyId, token)),
      ]);
      const notasJson = await notasRes.json().catch(() => null);
      if (!notasRes.ok) throw new Error(notasJson?.error || 'No se pudieron cargar las notas de débito.');
      setNotas(notasJson?.notas ?? []);
      setNextCursor(notasJson?.nextCursor ?? null);
      setFacturas(
        (listaFacturas as any[])
          .filter((f) => String(f.estadoSRI || '').toUpperCase() === 'AUTORIZADO')
          .map((f) => ({
            id: String(f.id),
            numero: String(f.numero),
            clienteNombre: String(f.clienteNombre || ''),
            fechaEmision: String(f.fechaEmision || ''),
            total: Number(f.total || 0),
          }))
      );
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    } finally {
      setLoading(false);
    }
  }, [authFetch, companyId, toast, user, period]);

  const loadMore = async () => {
    if (!companyId || !nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await authFetch(`/api/notas-debito?companyId=${encodeURIComponent(companyId)}&${listParams(period, { cursor: nextCursor })}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar más notas.');
      setNotas((current) => [...current, ...(json?.notas ?? [])]);
      setNextCursor(json?.nextCursor ?? null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Notas de débito', description: error?.message });
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const actualizarMotivo = (id: string, campo: keyof MotivoForm, valor: string) =>
    setMotivos((actuales) => actuales.map((m) => (m.id === id ? { ...m, [campo]: valor } : m)));

  const emitirNota = async (notaId: string) => {
    const response = await authFetch(`/api/notas-debito/${notaId}/emitir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const detalle = Array.isArray(result?.mensajes) && result.mensajes.length ? `\n${result.mensajes.join('\n')}` : '';
      throw new Error(`${result?.error || 'No se pudo emitir la nota de débito.'}${detalle}`);
    }
    return result;
  };

  const avisoEmision = (result: any) =>
    toast({
      title: 'Nota de débito autorizada',
      description:
        `${result.numero} · Estado SRI: ${result.estadoSRI}.` +
        (result.contabilizada ? ' Asiento y saldo de la factura actualizados.' : '') +
        (result.correo?.status === 'sent' ? ' RIDE y XML enviados al cliente.' : ''),
    });

  const errorEmision = (error: any) =>
    toast({
      variant: 'destructive',
      title: 'Error al emitir',
      description: <span className="whitespace-pre-line">{error.message}</span>,
      duration: 20000,
    });

  const guardar = async (emitir: boolean) => {
    if (!companyId || !user) return;
    if (!facturaId) {
      toast({ variant: 'destructive', title: 'Falta la factura', description: 'Elige la factura autorizada a la que se aplica el cargo.' });
      return;
    }
    if (totales.base <= 0 || motivos.some((m) => (Number(m.valor) || 0) > 0 && !m.razon.trim())) {
      toast({ variant: 'destructive', title: 'Motivos incompletos', description: 'Cada motivo necesita una descripción y un valor mayor que 0.' });
      return;
    }
    setSaving(true);
    try {
      const response = await authFetch('/api/notas-debito', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          facturaId,
          fecha,
          tarifaIva: Number(tarifaIva),
          motivos: motivos
            .filter((m) => m.razon.trim() || Number(m.valor) > 0)
            .map((m) => ({ reasonCode: m.reasonCode, razon: m.razon.trim(), valor: Number(m.valor) })),
          notas: notasInternas.trim(),
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar la nota de débito.');

      if (emitir) {
        try {
          avisoEmision(await emitirNota(result.notaId));
        } catch (error: any) {
          errorEmision(error);
        }
      } else {
        toast({ title: 'Borrador guardado', description: `${result.numero}. Usa "Emitir SRI" para enviarla.` });
      }
      setFacturaId('');
      setMotivos([nuevoMotivo()]);
      setNotasInternas('');
      await loadData();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    } finally {
      setSaving(false);
    }
  };

  const conTrabajo = async (id: string, accion: () => Promise<void>) => {
    setTrabajando(id);
    try {
      await accion();
    } finally {
      setTrabajando(null);
    }
  };

  const emitirDesdeLista = (nota: NotaDebito) =>
    conTrabajo(nota.id, async () => {
      try {
        avisoEmision(await emitirNota(nota.id));
      } catch (error: any) {
        errorEmision(error);
      }
      await loadData();
    });

  const descargar = (nota: NotaDebito, tipo: 'ride' | 'xml') =>
    conTrabajo(nota.id, async () => {
      const response = await authFetch(`/api/notas-debito/${nota.id}/${tipo}?companyId=${encodeURIComponent(companyId!)}`);
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        toast({ variant: 'destructive', title: 'Error', description: result?.error || 'No se pudo descargar.' });
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      if (tipo === 'ride') window.open(url, '_blank', 'noopener');
      else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `nota-debito-${nota.numero}.xml`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  const enviarCorreo = (nota: NotaDebito) => {
    const destino = window.prompt('Enviar RIDE y XML a:', nota.correo?.destinatario || nota.clienteEmail || '');
    if (!destino) return;
    void conTrabajo(nota.id, async () => {
      const response = await authFetch(`/api/notas-debito/${nota.id}/enviar-correo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, to: destino.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) toast({ variant: 'destructive', title: 'No se envió', description: result?.error });
      else toast({ title: 'Nota de débito enviada', description: `RIDE y XML enviados a ${destino.trim()}.` });
      await loadData();
    });
  };

  const eliminar = (nota: NotaDebito) => {
    if (!window.confirm(`¿Eliminar la nota de débito ${nota.numero}?`)) return;
    void conTrabajo(nota.id, async () => {
      const response = await authFetch(`/api/notas-debito/${nota.id}/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) toast({ variant: 'destructive', title: 'Error', description: result?.error });
      await loadData();
    });
  };

  const filtradas = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return notas;
    return notas.filter((n) =>
      [n.numero, n.facturaNumero, n.clienteNombre, n.clienteIdentificacion, ...n.motivos.map((m) => m.razon)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term))
    );
  }, [notas, searchTerm]);

  const sriBadge = (nota: NotaDebito) => {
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

  return (
    <div className="flex h-full flex-col space-y-6 p-6">
      <div className="flex items-center gap-3">
        <SidebarTrigger className="md:hidden" />
        <div>
          <h1 className="text-3xl font-bold">Notas de débito</h1>
          <p className="text-muted-foreground">Cargos adicionales sobre una factura autorizada: intereses, costos, diferencias de precio o recargos.</p>
        </div>
      </div>

      <Alert>
        <FilePlus2 className="h-4 w-4" />
        <AlertTitle>Se emite al SRI como comprobante electrónico</AlertTitle>
        <AlertDescription>
          Al autorizarse, se registra el asiento, sube el saldo por cobrar de la factura y se envían el RIDE y el XML al cliente.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>Nueva nota de débito</CardTitle>
          <CardDescription>Elige la factura autorizada y detalla cada cargo.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2 md:col-span-2">
              <Label>Factura que se modifica *</Label>
              <Select value={facturaId} onValueChange={setFacturaId}>
                <SelectTrigger>
                  <SelectValue placeholder={facturas.length ? 'Seleccione la factura autorizada' : 'No hay facturas autorizadas'} />
                </SelectTrigger>
                <SelectContent>
                  {facturas.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.numero} · {f.clienteNombre} · {f.fechaEmision} · {formatCurrency(f.total)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="nd-fecha">Fecha de emisión</Label>
              <Input id="nd-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Motivos del cargo *</Label>
              <Button type="button" size="sm" variant="outline" onClick={() => setMotivos((m) => [...m, nuevoMotivo()])}>
                <Plus className="mr-2 h-4 w-4" />
                Agregar motivo
              </Button>
            </div>
            {motivos.map((m) => (
              <div key={m.id} className="grid gap-2 md:grid-cols-[220px_1fr_140px_40px]">
                <Select value={m.reasonCode} onValueChange={(v) => actualizarMotivo(m.id, 'reasonCode', v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MOTIVOS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input placeholder="Detalle (ej.: 15 días de mora)" value={m.razon} onChange={(e) => actualizarMotivo(m.id, 'razon', e.target.value)} />
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Valor sin IVA"
                  value={m.valor}
                  onChange={(e) => actualizarMotivo(m.id, 'valor', e.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Quitar motivo"
                  disabled={motivos.length === 1}
                  onClick={() => setMotivos((actuales) => actuales.filter((x) => x.id !== m.id))}
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-[160px_1fr_auto] md:items-end">
            <div className="space-y-2">
              <Label>IVA</Label>
              <Select value={tarifaIva} onValueChange={setTarifaIva}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TARIFAS_IVA.map((t) => (
                    <SelectItem key={t} value={String(t)}>
                      {t}%
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="nd-notas">Notas internas</Label>
              <Textarea id="nd-notas" rows={1} value={notasInternas} onChange={(e) => setNotasInternas(e.target.value)} />
            </div>
            <div className="rounded-md border px-4 py-2 text-sm">
              <div className="flex justify-between gap-6"><span className="text-muted-foreground">Subtotal</span><span>{formatCurrency(totales.base)}</span></div>
              <div className="flex justify-between gap-6"><span className="text-muted-foreground">IVA</span><span>{formatCurrency(totales.iva)}</span></div>
              <div className="flex justify-between gap-6 font-semibold"><span>Total</span><span>{formatCurrency(totales.total)}</span></div>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => guardar(false)} disabled={saving}>
              Guardar borrador
            </Button>
            <Button onClick={() => guardar(true)} disabled={saving} className="bg-[#1e61f0] hover:bg-[#1e61f0]/90">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Guardar y emitir al SRI
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <CardTitle>Notas de débito</CardTitle>
            <CardDescription>{notas.length} cargadas</CardDescription>
            <div className="mt-3">
              <PeriodBar period={period} onChange={setPeriod} options={['mes', '3m', 'anio', 'todo', 'custom']} />
            </div>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Buscar número, factura o cliente" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando…
            </div>
          ) : filtradas.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No hay notas de débito.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Factura</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Motivos</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>SRI</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtradas.map((nota) => {
                    const autorizada = String(nota.estadoSRI).toUpperCase() === 'AUTORIZADO';
                    return (
                      <TableRow key={nota.id}>
                        <TableCell className="font-medium whitespace-nowrap">{nota.numero}</TableCell>
                        <TableCell className="whitespace-nowrap">{nota.fechaEmision}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{nota.facturaNumero || '—'}</TableCell>
                        <TableCell>{nota.clienteNombre}</TableCell>
                        <TableCell className="max-w-xs truncate text-sm">{nota.motivos.map((m) => m.razon).join(' · ')}</TableCell>
                        <TableCell className="text-right font-semibold">{formatCurrency(nota.total)}</TableCell>
                        <TableCell>{sriBadge(nota)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!autorizada && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={trabajando === nota.id || !nota.facturaId}
                                title={nota.facturaId ? undefined : 'Nota antigua sin factura ligada: créala de nuevo eligiendo la factura.'}
                                onClick={() => void emitirDesdeLista(nota)}
                              >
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
                                {autorizada ? (
                                  <>
                                    <DropdownMenuItem onClick={() => void descargar(nota, 'ride')}>
                                      <FileDown className="mr-2 h-4 w-4" />
                                      Ver RIDE (PDF)
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => void descargar(nota, 'xml')}>
                                      <FileCode2 className="mr-2 h-4 w-4" />
                                      Descargar XML autorizado
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => enviarCorreo(nota)}>
                                      <Mail className="mr-2 h-4 w-4" />
                                      {nota.correo?.estado === 'enviado' ? 'Reenviar por correo' : 'Enviar por correo'}
                                    </DropdownMenuItem>
                                  </>
                                ) : (
                                  <DropdownMenuItem onClick={() => eliminar(nota)} className="text-red-600">
                                    <Trash2 className="mr-2 h-4 w-4" />
                                    Eliminar
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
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
