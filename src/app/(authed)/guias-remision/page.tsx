'use client';

import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileCode2, FileDown, Loader2, Mail, MoreVertical, Plus, Search, Send, Trash2, Truck } from 'lucide-react';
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

type FacturaItem = { productoId: string | null; presentacionId?: string; codigo: string; descripcion: string; cantidad: number; pendiente: number };
type Factura = {
  id: string;
  numero: string;
  fechaEmision: string;
  clienteNombre: string;
  clienteIdentificacion: string;
  clienteDireccion: string;
  clienteEmail: string;
  items: FacturaItem[];
};
type Transportista = { razonSocial: string; identificacion: string; placa: string };
type Guia = {
  id: string;
  numero: string;
  fechaIniTransporte: string;
  fechaFinTransporte: string;
  facturaNumero: string | null;
  destinatarioNombre: string;
  destinatarioEmail: string | null;
  destino: string;
  motivo: string;
  transportista: string;
  placa: string;
  acompanante?: string | null;
  items: { descripcion: string; cantidad: number }[];
  estadoSRI: string;
  sriProximoReintento: string | null;
  correo: { estado: string; destinatario: string } | null;
};
type ItemForm = { id: string; productoId: string | null; presentacionId?: string; codigo: string; descripcion: string; cantidad: string; maximo: number | null };

const nuevoItem = (x: Partial<ItemForm> = {}): ItemForm => ({
  id: crypto.randomUUID(),
  productoId: null,
  codigo: '',
  descripcion: '',
  cantidad: '',
  maximo: null,
  ...x,
});

const SIN_FACTURA = 'sin-factura';

export default function GuiasRemisionPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;
  const [guias, setGuias] = useState<Guia[]>([]);
  const [facturas, setFacturas] = useState<Factura[]>([]);
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [origen, setOrigen] = useState('');
  const [fechaIni, setFechaIni] = useState(hoyEcuador());
  const [fechaFin, setFechaFin] = useState(hoyEcuador());
  const [dirPartida, setDirPartida] = useState('');
  const [transportista, setTransportista] = useState<Transportista>({ razonSocial: '', identificacion: '', placa: '' });
  const [conAcompanante, setConAcompanante] = useState(false);
  const [acompanante, setAcompanante] = useState({ nombre: '', identificacion: '' });
  const [destinatario, setDestinatario] = useState({ identificacion: '', razonSocial: '', direccion: '', email: '' });
  const [motivo, setMotivo] = useState('venta');
  const [motivoTexto, setMotivoTexto] = useState('');
  const [ruta, setRuta] = useState('');
  const [codEstabDestino, setCodEstabDestino] = useState('');
  const [items, setItems] = useState<ItemForm[]>([]);

  const factura = facturas.find((f) => f.id === origen) ?? null;
  const conFactura = Boolean(factura);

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
      const res = await authFetch(`/api/guias-remision?companyId=${encodeURIComponent(companyId)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar las guías de remisión.');
      setGuias(json.guias ?? []);
      setFacturas(json.facturas ?? []);
      setMotivos(json.motivos ?? {});
      const pred = json.predeterminados ?? {};
      setDirPartida((actual) => actual || pred.dirPartida || '');
      if (pred.transportista) setTransportista((actual) => (actual.razonSocial ? actual : pred.transportista));
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    } finally {
      setLoading(false);
    }
  }, [authFetch, companyId, toast, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const elegirOrigen = (valor: string) => {
    setOrigen(valor);
    const f = facturas.find((x) => x.id === valor);
    if (f) {
      setDestinatario({ identificacion: f.clienteIdentificacion, razonSocial: f.clienteNombre, direccion: f.clienteDireccion, email: f.clienteEmail });
      setMotivo('venta');
      setItems(
        f.items
          .filter((it) => it.pendiente > 0)
          .map((it) => nuevoItem({ productoId: it.productoId, presentacionId: it.presentacionId, codigo: it.codigo, descripcion: it.descripcion, cantidad: String(it.pendiente), maximo: it.pendiente }))
      );
      if (fechaIni < f.fechaEmision) setFechaIni(f.fechaEmision);
    } else {
      setDestinatario({ identificacion: '', razonSocial: '', direccion: '', email: '' });
      setMotivo('traslado_establecimientos');
      setItems([nuevoItem()]);
    }
  };

  const actualizarItem = (id: string, cambios: Partial<ItemForm>) =>
    setItems((actuales) => actuales.map((x) => (x.id === id ? { ...x, ...cambios } : x)));

  const emitir = async (guiaId: string) => {
    const response = await authFetch(`/api/guias-remision/${guiaId}/emitir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const detalle = Array.isArray(result?.mensajes) && result.mensajes.length ? `\n${result.mensajes.join('\n')}` : '';
      throw new Error(`${result?.error || 'No se pudo emitir la guía de remisión.'}${detalle}`);
    }
    return result;
  };

  const avisoEmision = (result: any) =>
    toast({
      title: 'Guía de remisión autorizada',
      description: `${result.numero} · Estado SRI: ${result.estadoSRI}.${result.correo?.status === 'sent' ? ' RIDE y XML enviados al destinatario.' : ''}`,
    });

  const errorEmision = (error: any) =>
    toast({ variant: 'destructive', title: 'Error al emitir', description: <span className="whitespace-pre-line">{error.message}</span>, duration: 20000 });

  const guardar = async (conEmision: boolean) => {
    if (!companyId || !user) return;
    if (!origen) {
      toast({ variant: 'destructive', title: 'Falta el origen', description: 'Elige la factura que respalda el traslado, o "Sin factura".' });
      return;
    }
    if (conAcompanante && (!acompanante.nombre.trim() || !acompanante.identificacion.trim())) {
      toast({ variant: 'destructive', title: 'Faltan datos del acompañante', description: 'Escribe su nombre y su cédula o pasaporte, o desmarca la casilla.' });
      return;
    }
    setSaving(true);
    try {
      const response = await authFetch('/api/guias-remision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          facturaId: conFactura ? origen : undefined,
          fechaIniTransporte: fechaIni,
          fechaFinTransporte: fechaFin,
          dirPartida,
          transportista,
          acompanante: conAcompanante ? acompanante : undefined,
          destinatario: { identificacion: destinatario.identificacion, razonSocial: destinatario.razonSocial, direccion: destinatario.direccion },
          destinatarioEmail: destinatario.email.trim() || undefined,
          motivo,
          motivoTexto,
          ruta,
          codEstabDestino: codEstabDestino || undefined,
          items: items.map((x) => ({ productoId: x.productoId, presentacionId: x.presentacionId, codigo: x.codigo, descripcion: x.descripcion, cantidad: Number(x.cantidad) })),
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar la guía de remisión.');
      if (conEmision) {
        try {
          avisoEmision(await emitir(result.guiaId));
        } catch (error: any) {
          errorEmision(error);
        }
      } else {
        toast({ title: 'Borrador guardado', description: `${result.numero}. Usa "Emitir SRI" para enviarla.` });
      }
      setOrigen('');
      setItems([]);
      setDestinatario({ identificacion: '', razonSocial: '', direccion: '', email: '' });
      setRuta('');
      setConAcompanante(false);
      setAcompanante({ nombre: '', identificacion: '' });
      setCodEstabDestino('');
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

  const emitirDesdeLista = (g: Guia) =>
    conTrabajo(g.id, async () => {
      try {
        avisoEmision(await emitir(g.id));
      } catch (error: any) {
        errorEmision(error);
      }
      await loadData();
    });

  const descargar = (g: Guia, tipo: 'ride' | 'xml') =>
    conTrabajo(g.id, async () => {
      const response = await authFetch(`/api/guias-remision/${g.id}/${tipo}?companyId=${encodeURIComponent(companyId!)}`);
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
        link.download = `guia-remision-${g.numero}.xml`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  const enviarCorreo = (g: Guia) => {
    const destino = window.prompt('Enviar RIDE y XML a:', g.correo?.destinatario || g.destinatarioEmail || '');
    if (!destino) return;
    void conTrabajo(g.id, async () => {
      const response = await authFetch(`/api/guias-remision/${g.id}/enviar-correo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, to: destino.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) toast({ variant: 'destructive', title: 'No se envió', description: result?.error });
      else toast({ title: 'Guía enviada', description: `RIDE y XML enviados a ${destino.trim()}.` });
      await loadData();
    });
  };

  const eliminar = (g: Guia) => {
    if (!window.confirm(`¿Eliminar la guía de remisión ${g.numero}?`)) return;
    void conTrabajo(g.id, async () => {
      const response = await authFetch(`/api/guias-remision/${g.id}/delete`, {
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
    if (!term) return guias;
    return guias.filter((g) =>
      [g.numero, g.facturaNumero, g.destinatarioNombre, g.transportista, g.placa, g.acompanante].filter(Boolean).some((v) => String(v).toLowerCase().includes(term))
    );
  }, [guias, searchTerm]);

  const sriBadge = (g: Guia) => {
    const estado = String(g.estadoSRI || 'No enviado').toUpperCase();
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
        <Badge className={clase}>{g.estadoSRI || 'No enviado'}</Badge>
        {g.sriProximoReintento && (
          <p className="mt-1 text-xs text-muted-foreground">
            Reintento automático{' '}
            {new Date(g.sriProximoReintento).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' })}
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
          <h1 className="text-3xl font-bold">Guías de remisión</h1>
          <p className="text-muted-foreground">Respaldo electrónico del traslado de mercadería.</p>
        </div>
      </div>

      <Alert>
        <Truck className="h-4 w-4" />
        <AlertTitle>Se emite el día en que empieza el traslado</AlertTitle>
        <AlertDescription>
          La guía no mueve inventario ni contabilidad: la venta ya lo hizo. Con factura, no puedes trasladar más de lo facturado. Al autorizarse,
          se envían el RIDE y el XML al destinatario.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>Nueva guía de remisión</CardTitle>
          <CardDescription>Elige la factura que respalda el traslado o regístralo sin factura.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2 md:col-span-2">
              <Label>Respaldo del traslado *</Label>
              <Select value={origen} onValueChange={elegirOrigen}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccione una factura autorizada o «Sin factura»" />
                </SelectTrigger>
                <SelectContent>
                  {facturas.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      Factura {f.numero} · {f.clienteNombre} · {f.fechaEmision}
                    </SelectItem>
                  ))}
                  <SelectItem value={SIN_FACTURA}>Sin factura (traslado entre establecimientos, consignación…)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-2">
                <Label htmlFor="gr-ini">Inicio</Label>
                <Input id="gr-ini" type="date" value={fechaIni} onChange={(e) => setFechaIni(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gr-fin">Fin</Label>
                <Input id="gr-fin" type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="gr-partida">Punto de partida *</Label>
            <Input id="gr-partida" value={dirPartida} onChange={(e) => setDirPartida(e.target.value)} placeholder="Dirección desde donde sale la mercadería" />
          </div>

          <div>
            <p className="mb-2 text-sm font-medium">Transportista</p>
            <div className="grid gap-3 md:grid-cols-3">
              <Input placeholder="Nombre o razón social *" value={transportista.razonSocial} onChange={(e) => setTransportista((t) => ({ ...t, razonSocial: e.target.value }))} />
              <Input placeholder="Cédula, RUC o pasaporte *" value={transportista.identificacion} onChange={(e) => setTransportista((t) => ({ ...t, identificacion: e.target.value.trim() }))} />
              <Input placeholder="Placa del vehículo *" value={transportista.placa} onChange={(e) => setTransportista((t) => ({ ...t, placa: e.target.value.toUpperCase() }))} />
            </div>
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={conAcompanante} onChange={(e) => setConAcompanante(e.target.checked)} />
              Viaja con un acompañante
            </label>
            {conAcompanante && (
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <Input className="md:col-span-2" aria-label="Nombre del acompañante" placeholder="Nombre del acompañante *" value={acompanante.nombre} onChange={(e) => setAcompanante((a) => ({ ...a, nombre: e.target.value }))} />
                <Input aria-label="Cédula o pasaporte del acompañante" placeholder="Cédula o pasaporte *" value={acompanante.identificacion} onChange={(e) => setAcompanante((a) => ({ ...a, identificacion: e.target.value }))} />
              </div>
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-medium">Destinatario</p>
            <div className="grid gap-3 md:grid-cols-3">
              <Input placeholder="Identificación *" value={destinatario.identificacion} onChange={(e) => setDestinatario((d) => ({ ...d, identificacion: e.target.value.trim() }))} />
              <Input className="md:col-span-2" placeholder="Nombre o razón social *" value={destinatario.razonSocial} onChange={(e) => setDestinatario((d) => ({ ...d, razonSocial: e.target.value }))} />
              <Input className="md:col-span-2" placeholder="Dirección de destino *" value={destinatario.direccion} onChange={(e) => setDestinatario((d) => ({ ...d, direccion: e.target.value }))} />
              <Input type="email" placeholder="Correo (para enviar la guía)" value={destinatario.email} onChange={(e) => setDestinatario((d) => ({ ...d, email: e.target.value }))} />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-2">
              <Label>Motivo del traslado *</Label>
              <Select value={motivo} onValueChange={setMotivo}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(motivos).map(([clave, nombre]) => (
                    <SelectItem key={clave} value={clave}>
                      {nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {motivo === 'otros' && <Input placeholder="Describe el motivo" value={motivoTexto} onChange={(e) => setMotivoTexto(e.target.value)} />}
            </div>
            <div className="space-y-2">
              <Label htmlFor="gr-ruta">Ruta (opcional)</Label>
              <Input id="gr-ruta" value={ruta} onChange={(e) => setRuta(e.target.value)} placeholder="Ambato - Latacunga - Quito" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gr-estab">Establecimiento destino (opcional)</Label>
              <Input id="gr-estab" inputMode="numeric" value={codEstabDestino} onChange={(e) => setCodEstabDestino(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="002" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Mercadería trasladada *</Label>
              {!conFactura && origen && (
                <Button type="button" size="sm" variant="outline" onClick={() => setItems((x) => [...x, nuevoItem()])}>
                  <Plus className="mr-2 h-4 w-4" />
                  Agregar
                </Button>
              )}
            </div>
            {!origen && <p className="text-sm text-muted-foreground">Elige el respaldo del traslado para cargar la mercadería.</p>}
            {items.map((x) => (
              <div key={x.id} className="grid gap-2 md:grid-cols-[120px_1fr_130px_40px] md:items-center">
                <Input placeholder="Código" value={x.codigo} disabled={conFactura} onChange={(e) => actualizarItem(x.id, { codigo: e.target.value })} />
                <Input placeholder="Descripción" value={x.descripcion} disabled={conFactura} onChange={(e) => actualizarItem(x.id, { descripcion: e.target.value })} />
                <div>
                  <Input type="number" min="0" step="0.01" aria-label="Cantidad" value={x.cantidad} onChange={(e) => actualizarItem(x.id, { cantidad: e.target.value })} />
                  {x.maximo != null && <p className="mt-0.5 text-xs text-muted-foreground">Quedan {x.maximo}</p>}
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label="Quitar" disabled={items.length === 1} onClick={() => setItems((a) => a.filter((y) => y.id !== x.id))}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => guardar(false)} disabled={saving || !origen}>
              Guardar borrador
            </Button>
            <Button onClick={() => guardar(true)} disabled={saving || !origen} className="bg-[#1e61f0] hover:bg-[#1e61f0]/90">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Guardar y emitir al SRI
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <CardTitle>Guías emitidas</CardTitle>
            <CardDescription>{guias.length} registradas</CardDescription>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Buscar número, factura, destinatario o placa" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando…
            </div>
          ) : filtradas.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No hay guías de remisión.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Traslado</TableHead>
                    <TableHead>Factura</TableHead>
                    <TableHead>Destinatario</TableHead>
                    <TableHead>Transporte</TableHead>
                    <TableHead>Mercadería</TableHead>
                    <TableHead>SRI</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtradas.map((g) => {
                    const autorizada = String(g.estadoSRI).toUpperCase() === 'AUTORIZADO';
                    return (
                      <TableRow key={g.id}>
                        <TableCell className="font-medium whitespace-nowrap">{g.numero}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {g.fechaIniTransporte}
                          {g.fechaFinTransporte !== g.fechaIniTransporte ? ` → ${g.fechaFinTransporte}` : ''}
                          <p className="text-xs text-muted-foreground">{g.motivo}</p>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{g.facturaNumero || '—'}</TableCell>
                        <TableCell>
                          {g.destinatarioNombre}
                          <p className="max-w-[220px] truncate text-xs text-muted-foreground">{g.destino}</p>
                        </TableCell>
                        <TableCell className="text-sm">
                          {g.transportista}
                          <p className="text-xs text-muted-foreground">
                            {g.placa}
                            {g.acompanante ? ` · con ${g.acompanante}` : ''}
                          </p>
                        </TableCell>
                        <TableCell className="max-w-xs truncate text-sm">{g.items.map((x) => `${x.cantidad} ${x.descripcion}`).join(' · ')}</TableCell>
                        <TableCell>{sriBadge(g)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!autorizada && (
                              <Button size="sm" variant="outline" disabled={trabajando === g.id} onClick={() => void emitirDesdeLista(g)}>
                                {trabajando === g.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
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
                                    <DropdownMenuItem onClick={() => void descargar(g, 'ride')}>
                                      <FileDown className="mr-2 h-4 w-4" />
                                      Ver RIDE (PDF)
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => void descargar(g, 'xml')}>
                                      <FileCode2 className="mr-2 h-4 w-4" />
                                      Descargar XML autorizado
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => enviarCorreo(g)}>
                                      <Mail className="mr-2 h-4 w-4" />
                                      {g.correo?.estado === 'enviado' ? 'Reenviar por correo' : 'Enviar por correo'}
                                    </DropdownMenuItem>
                                  </>
                                ) : (
                                  <DropdownMenuItem onClick={() => eliminar(g)} className="text-red-600">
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
        </CardContent>
      </Card>
    </div>
  );
}
