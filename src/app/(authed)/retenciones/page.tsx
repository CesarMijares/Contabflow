'use client';

import { SearchableSelect } from '@/components/ui/searchable-select';
import { LoadMore, PeriodBar, listParams, periodFor, type Period } from '@/components/period-list';
import Link from 'next/link';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FileCode2, FileDown, Loader2, Mail, MoreVertical, Percent, Plus, Search, Send, Trash2 } from 'lucide-react';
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
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';

type Concepto = { codigo: string; concepto: string; porcentaje: number };
type Catalogo = { vigenteDesde: string; renta: Concepto[]; iva: Concepto[]; sustentos: Record<string, string> };

type Compra = {
  id: string;
  fecha: string;
  numeroDocumento: string;
  proveedorNombre: string;
  proveedorRuc: string;
  subtotal: number;
  iva: number;
  total: number;
  saldo: number;
  numeroValido: boolean;
  autorizacionProveedor: string | null;
  sustentoSugerido?: string;
  retencionEnCursoId: string | null;
};

type Retencion = {
  id: string;
  numero: string;
  fechaEmision: string;
  compraId: string;
  facturaProveedor: string;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  proveedorEmail: string | null;
  lineas: { impuesto: '1' | '2'; codigo: string; porcentaje: number; baseImponible: number; valorRetenido: number }[];
  totalRenta: number;
  totalIva: number;
  total: number;
  estadoSRI: string;
  sriProximoReintento: string | null;
  correo: { estado: string; destinatario: string; detalle: string | null } | null;
  accountingWarning: string | null;
};

type LineaForm = { id: string; impuesto: '1' | '2'; codigo: string; base: string };

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(Number(value ?? 0));

/**
 * Valor retenido en centavos, redondeado como en el servidor.
 * En seguros (322) lo ingresado es la prima y la base es el 10 % de la prima (guía Formulario 103).
 */
const retenidoCents = (base: string, porcentaje: number, codigo?: string) => {
  const ingresada = Math.round((Number(base) || 0) * 100);
  const efectiva = codigo === '322' ? Math.round(ingresada * 0.1) : ingresada;
  return Math.round((efectiva * porcentaje) / 100);
};

const nuevaLinea = (impuesto: '1' | '2', codigo: string, base = ''): LineaForm => ({ id: crypto.randomUUID(), impuesto, codigo, base });

export default function RetencionesPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;
  const [retenciones, setRetenciones] = useState<Retencion[]>([]);
  const [compras, setCompras] = useState<Compra[]>([]);
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null);
  const [agente, setAgente] = useState(true);
  const [loading, setLoading] = useState(true);
  // Ítem 48: retenciones por período en páginas de 50.
  const [period, setPeriod] = useState<Period>(() => periodFor('3m'));
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [compraId, setCompraId] = useState('');
  const [fecha, setFecha] = useState(hoyEcuador());
  const [sustento, setSustento] = useState('01');
  const [autorizacion, setAutorizacion] = useState('');
  const [emailProveedor, setEmailProveedor] = useState('');
  const [lineas, setLineas] = useState<LineaForm[]>([]);

  const compra = compras.find((c) => c.id === compraId) ?? null;

  const porcentaje = useCallback(
    (l: LineaForm) => (l.impuesto === '1' ? catalogo?.renta : catalogo?.iva)?.find((c) => c.codigo === l.codigo)?.porcentaje ?? 0,
    [catalogo]
  );

  const totales = useMemo(() => {
    let renta = 0;
    let iva = 0;
    for (const l of lineas) {
      const valor = retenidoCents(l.base, porcentaje(l), l.impuesto === '1' ? l.codigo : undefined);
      if (l.impuesto === '1') renta += valor;
      else iva += valor;
    }
    return { renta: renta / 100, iva: iva / 100, total: (renta + iva) / 100 };
  }, [lineas, porcentaje]);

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
      const res = await authFetch(`/api/retenciones?companyId=${encodeURIComponent(companyId)}&${listParams(period)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar las retenciones.');
      setRetenciones(json.retenciones ?? []);
      setNextCursor(json.nextCursor ?? null);
      setCompras(json.compras ?? []);
      setCatalogo(json.catalogo ?? null);
      setAgente(Boolean(json.agenteRetencion));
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
      const res = await authFetch(`/api/retenciones?companyId=${encodeURIComponent(companyId)}&${listParams(period, { cursor: nextCursor, solo: true })}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar más retenciones.');
      setRetenciones((current) => [...current, ...(json.retenciones ?? [])]);
      setNextCursor(json.nextCursor ?? null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Retenciones', description: error?.message });
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Al elegir la compra: autorización guardada y retenciones sugeridas (bienes 2 % y 30 % del IVA).
  const elegirCompra = (id: string) => {
    setCompraId(id);
    const c = compras.find((x) => x.id === id);
    if (!c) return;
    setAutorizacion(c.autorizacionProveedor || '');
    setSustento(c.sustentoSugerido || '01');
    const sugeridas = [nuevaLinea('1', '312', c.subtotal.toFixed(2))];
    if (c.iva > 0) sugeridas.push(nuevaLinea('2', '1', c.iva.toFixed(2)));
    setLineas(sugeridas);
  };

  const actualizarLinea = (id: string, cambios: Partial<LineaForm>) =>
    setLineas((actuales) => actuales.map((l) => (l.id === id ? { ...l, ...cambios } : l)));

  const emitir = async (retencionId: string) => {
    const response = await authFetch(`/api/retenciones/${retencionId}/emitir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const detalle = Array.isArray(result?.mensajes) && result.mensajes.length ? `\n${result.mensajes.join('\n')}` : '';
      throw new Error(`${result?.error || 'No se pudo emitir la retención.'}${detalle}`);
    }
    return result;
  };

  const avisoEmision = (result: any) =>
    toast({
      title: 'Retención autorizada',
      description:
        `${result.numero} · Estado SRI: ${result.estadoSRI}.` +
        (result.contabilizada ? ' Asiento registrado y saldo de la compra actualizado.' : '') +
        (result.correo?.status === 'sent' ? ' RIDE y XML enviados al proveedor.' : ''),
    });

  const errorEmision = (error: any) =>
    toast({
      variant: 'destructive',
      title: 'Error al emitir',
      description: <span className="whitespace-pre-line">{error.message}</span>,
      duration: 20000,
    });

  const guardar = async (conEmision: boolean) => {
    if (!companyId || !user) return;
    if (!compra) {
      toast({ variant: 'destructive', title: 'Falta la compra', description: 'Elige la factura del proveedor sobre la que retienes.' });
      return;
    }
    setSaving(true);
    try {
      const response = await authFetch('/api/retenciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          compraId,
          fecha,
          codSustento: sustento,
          numeroAutorizacion: autorizacion.trim(),
          proveedorEmail: emailProveedor.trim() || undefined,
          retenciones: lineas.map((l) => ({ impuesto: l.impuesto, codigo: l.codigo, baseImponible: Number(l.base) })),
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar la retención.');
      if (result.aviso) toast({ variant: 'warning', title: 'Fuera de plazo', description: result.aviso });

      if (conEmision) {
        try {
          avisoEmision(await emitir(result.retencionId));
        } catch (error: any) {
          errorEmision(error);
        }
      } else {
        toast({ title: 'Borrador guardado', description: `${result.numero}. Usa "Emitir SRI" para enviarla.` });
      }
      setCompraId('');
      setLineas([]);
      setAutorizacion('');
      setEmailProveedor('');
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

  const emitirDesdeLista = (r: Retencion) =>
    conTrabajo(r.id, async () => {
      try {
        avisoEmision(await emitir(r.id));
      } catch (error: any) {
        errorEmision(error);
      }
      await loadData();
    });

  const descargar = (r: Retencion, tipo: 'ride' | 'xml') =>
    conTrabajo(r.id, async () => {
      const response = await authFetch(`/api/retenciones/${r.id}/${tipo}?companyId=${encodeURIComponent(companyId!)}`);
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
        link.download = `retencion-${r.numero}.xml`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  const enviarCorreo = (r: Retencion) => {
    const destino = window.prompt('Enviar RIDE y XML a:', r.correo?.destinatario || r.proveedorEmail || '');
    if (!destino) return;
    void conTrabajo(r.id, async () => {
      const response = await authFetch(`/api/retenciones/${r.id}/enviar-correo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, to: destino.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) toast({ variant: 'destructive', title: 'No se envió', description: result?.error });
      else toast({ title: 'Retención enviada', description: `RIDE y XML enviados a ${destino.trim()}.` });
      await loadData();
    });
  };

  const eliminar = (r: Retencion) => {
    if (!window.confirm(`¿Eliminar la retención ${r.numero}?`)) return;
    void conTrabajo(r.id, async () => {
      const response = await authFetch(`/api/retenciones/${r.id}/delete`, {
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
    if (!term) return retenciones;
    return retenciones.filter((r) =>
      [r.numero, r.facturaProveedor, r.proveedorNombre, r.proveedorIdentificacion].filter(Boolean).some((v) => v.toLowerCase().includes(term))
    );
  }, [retenciones, searchTerm]);

  const sriBadge = (r: Retencion) => {
    const estado = String(r.estadoSRI || 'No enviado').toUpperCase();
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
        <Badge className={clase}>{r.estadoSRI || 'No enviado'}</Badge>
        {r.sriProximoReintento && (
          <p className="mt-1 text-xs text-muted-foreground">
            Reintento automático{' '}
            {new Date(r.sriProximoReintento).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' })}
          </p>
        )}
      </div>
    );
  };

  const deshabilitado = !agente || saving;

  return (
    <div className="flex h-full flex-col space-y-6 p-6">
      <div className="flex items-center gap-3">
        <SidebarTrigger className="md:hidden" />
        <div>
          <h1 className="text-3xl font-bold">Retenciones</h1>
          <p className="text-muted-foreground">Comprobante de retención electrónico sobre las facturas de tus proveedores.</p>
        </div>
      </div>

      {!loading && !agente ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Tu empresa no está marcada como agente de retención</AlertTitle>
          <AlertDescription>
            Solo los agentes de retención designados por el SRI emiten retenciones. Si lo eres, actívalo en{' '}
            <Link href="/configuracion-fiscal" className="underline">
              Configuración fiscal → Obligaciones
            </Link>
            .
          </AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <Percent className="h-4 w-4" />
          <AlertTitle>Plazo: 5 días desde que recibes la factura</AlertTitle>
          <AlertDescription>
            Al autorizarse se registra el asiento, baja el saldo por pagar de la compra y se envían el RIDE y el XML al proveedor. Porcentajes
            de renta vigentes desde {catalogo?.vigenteDesde ?? '2026-03-01'} (NAC-DGERCGC26-00000009).
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Nueva retención</CardTitle>
          <CardDescription>Elige la compra registrada y revisa los conceptos que retienes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2 md:col-span-2">
              <Label>Factura del proveedor (compra) *</Label>
              <SearchableSelect
                ariaLabel="Factura del proveedor"
                disabled={!agente}
                placeholder={compras.length ? 'Seleccione la compra' : 'No hay compras pendientes de retención'}
                searchPlaceholder="Número, proveedor o fecha…"
                value={compraId}
                onValueChange={elegirCompra}
                items={compras.map((c) => ({ value: c.id, label: `${c.numeroDocumento || 'Sin número'} · ${c.proveedorNombre} · ${c.fecha} · ${formatCurrency(c.total)}` }))}
              />
              {compra && !compra.numeroValido && (
                <p className="text-xs text-red-600">
                  Esta compra no tiene un número de factura con formato 001-001-000000123. Corrígelo en Compras antes de retener.
                </p>
              )}
              {compra?.retencionEnCursoId && <p className="text-xs text-amber-700">Esta compra ya tiene una retención en proceso en el SRI.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="ret-fecha">Fecha de emisión</Label>
              <Input id="ret-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={!agente} />
            </div>
          </div>

          {compra && (
            <div className="grid gap-2 rounded-md border bg-muted/30 px-4 py-3 text-sm md:grid-cols-4">
              <div><span className="text-muted-foreground">Proveedor: </span>{compra.proveedorNombre} ({compra.proveedorRuc || 'sin RUC'})</div>
              <div><span className="text-muted-foreground">Subtotal: </span>{formatCurrency(compra.subtotal)}</div>
              <div><span className="text-muted-foreground">IVA: </span>{formatCurrency(compra.iva)}</div>
              <div><span className="text-muted-foreground">Saldo por pagar: </span>{formatCurrency(compra.saldo)}</div>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="ret-aut">Autorización de la factura del proveedor *</Label>
              <Input
                id="ret-aut"
                inputMode="numeric"
                placeholder="Clave de acceso de 49 dígitos (o 10 si es preimpresa)"
                value={autorizacion}
                onChange={(e) => setAutorizacion(e.target.value.replace(/\D/g, '').slice(0, 49))}
                disabled={!agente}
              />
            </div>
            <div className="space-y-2">
              <Label>Sustento tributario</Label>
              <Select value={sustento} onValueChange={setSustento} disabled={!agente}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(catalogo?.sustentos ?? { '01': 'Crédito tributario para IVA' }).map(([codigo, nombre]) => (
                    <SelectItem key={codigo} value={codigo}>
                      {codigo} · {nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Conceptos retenidos *</Label>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" disabled={!compra} onClick={() => setLineas((l) => [...l, nuevaLinea('1', '312')])}>
                  <Plus className="mr-2 h-4 w-4" />
                  Renta
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!compra || !compra.iva}
                  onClick={() => setLineas((l) => [...l, nuevaLinea('2', '1', compra?.iva.toFixed(2))])}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  IVA
                </Button>
              </div>
            </div>
            {!lineas.length && <p className="text-sm text-muted-foreground">Elige una compra para sugerir las retenciones.</p>}
            {lineas.map((l) => {
              const opciones = (l.impuesto === '1' ? catalogo?.renta : catalogo?.iva) ?? [];
              const valor = retenidoCents(l.base, porcentaje(l), l.impuesto === '1' ? l.codigo : undefined) / 100;
              return (
                <div key={l.id} className="grid gap-2 md:grid-cols-[70px_1fr_130px_110px_40px] md:items-center">
                  <Badge variant="outline" className="justify-center">{l.impuesto === '1' ? 'Renta' : 'IVA'}</Badge>
                  <SearchableSelect
                    ariaLabel={`Concepto de ${l.impuesto === '1' ? 'renta' : 'IVA'}`}
                    searchPlaceholder="Código o concepto…"
                    value={l.codigo}
                    onValueChange={(v) => actualizarLinea(l.id, { codigo: v })}
                    items={opciones.map((o) => ({ value: o.codigo, label: `${o.codigo} · ${o.concepto} · ${o.porcentaje}%` }))}
                  />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label={l.impuesto === '1' && l.codigo === '322' ? 'Prima del seguro' : 'Base imponible'}
                    placeholder={l.impuesto === '1' && l.codigo === '322' ? 'Prima' : 'Base'}
                    value={l.base}
                    onChange={(e) => actualizarLinea(l.id, { base: e.target.value })}
                  />
                  <span className="text-right text-sm font-medium">{formatCurrency(valor)}</span>
                  <Button type="button" variant="ghost" size="icon" aria-label="Quitar" onClick={() => setLineas((a) => a.filter((x) => x.id !== l.id))}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              );
            })}
            {lineas.some((l) => l.impuesto === '1' && l.codigo === '322') ? (
              <p className="text-xs text-muted-foreground">
                Seguros (322): ingresa la prima; la base imponible del casillero 322 es el 10 % de la prima y sobre esa base se calcula la retención.
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
            <div className="space-y-2">
              <Label htmlFor="ret-email">Correo del proveedor (opcional)</Label>
              <Input
                id="ret-email"
                type="email"
                placeholder="Si lo dejas vacío, se usa el correo registrado del proveedor"
                value={emailProveedor}
                onChange={(e) => setEmailProveedor(e.target.value)}
                disabled={!agente}
              />
            </div>
            <div className="rounded-md border px-4 py-2 text-sm">
              <div className="flex justify-between gap-6"><span className="text-muted-foreground">Renta</span><span>{formatCurrency(totales.renta)}</span></div>
              <div className="flex justify-between gap-6"><span className="text-muted-foreground">IVA</span><span>{formatCurrency(totales.iva)}</span></div>
              <div className="flex justify-between gap-6 font-semibold"><span>Total retenido</span><span>{formatCurrency(totales.total)}</span></div>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => guardar(false)} disabled={deshabilitado || !compra}>
              Guardar borrador
            </Button>
            <Button onClick={() => guardar(true)} disabled={deshabilitado || !compra} className="bg-[#1e61f0] hover:bg-[#1e61f0]/90">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Guardar y emitir al SRI
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <CardTitle>Retenciones emitidas</CardTitle>
            <CardDescription>{retenciones.length} cargadas</CardDescription>
            <div className="mt-3">
              <PeriodBar period={period} onChange={setPeriod} options={['mes', '3m', 'anio', 'todo', 'custom']} />
            </div>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Buscar número, factura o proveedor" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando…
            </div>
          ) : filtradas.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No hay retenciones.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Factura proveedor</TableHead>
                    <TableHead>Proveedor</TableHead>
                    <TableHead>Conceptos</TableHead>
                    <TableHead className="text-right">Retenido</TableHead>
                    <TableHead>SRI</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtradas.map((r) => {
                    const autorizada = String(r.estadoSRI).toUpperCase() === 'AUTORIZADO';
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium whitespace-nowrap">{r.numero}</TableCell>
                        <TableCell className="whitespace-nowrap">{r.fechaEmision}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{r.facturaProveedor}</TableCell>
                        <TableCell>{r.proveedorNombre}</TableCell>
                        <TableCell className="text-sm">
                          {r.lineas.map((l) => `${l.impuesto === '1' ? 'IR' : 'IVA'} ${l.codigo} ${l.porcentaje}%`).join(' · ')}
                          {r.accountingWarning && <p className="text-xs text-amber-700">{r.accountingWarning}</p>}
                        </TableCell>
                        <TableCell className="text-right font-semibold">{formatCurrency(r.total)}</TableCell>
                        <TableCell>{sriBadge(r)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!autorizada && (
                              <Button size="sm" variant="outline" disabled={trabajando === r.id || !agente} onClick={() => void emitirDesdeLista(r)}>
                                {trabajando === r.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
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
                                    <DropdownMenuItem onClick={() => void descargar(r, 'ride')}>
                                      <FileDown className="mr-2 h-4 w-4" />
                                      Ver RIDE (PDF)
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => void descargar(r, 'xml')}>
                                      <FileCode2 className="mr-2 h-4 w-4" />
                                      Descargar XML autorizado
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => enviarCorreo(r)}>
                                      <Mail className="mr-2 h-4 w-4" />
                                      {r.correo?.estado === 'enviado' ? 'Reenviar por correo' : 'Enviar por correo'}
                                    </DropdownMenuItem>
                                  </>
                                ) : (
                                  <DropdownMenuItem onClick={() => eliminar(r)} className="text-red-600">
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
          {!loading && retenciones.length > 0 ? (
            <LoadMore count={retenciones.length} period={period} hasMore={Boolean(nextCursor)} loading={loadingMore} onClick={() => void loadMore()} />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
