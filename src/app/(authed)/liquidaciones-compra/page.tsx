'use client';

import Link from 'next/link';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileCode2, FileDown, FileSignature, Loader2, Mail, MoreVertical, Search, Send, Trash2 } from 'lucide-react';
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

type Compra = {
  id: string;
  fecha: string;
  numeroDocumento: string | null;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  proveedorDireccion: string;
  proveedorEmail: string;
  total: number;
  items: { descripcion: string; cantidad: number; precio: number }[];
  liquidacionEnCursoId: string | null;
  problema: string | null;
};

type Liquidacion = {
  id: string;
  numero: string;
  fechaEmision: string;
  compraId: string;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  proveedorEmail: string | null;
  total: number;
  items: { descripcion: string; cantidad: number }[];
  estadoSRI: string;
  sriProximoReintento: string | null;
  correo: { estado: string; destinatario: string } | null;
};

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(Number(value ?? 0));

export default function LiquidacionesCompraPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;
  const [liquidaciones, setLiquidaciones] = useState<Liquidacion[]>([]);
  const [compras, setCompras] = useState<Compra[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const [compraId, setCompraId] = useState('');
  const [fecha, setFecha] = useState(hoyEcuador());
  const [proveedor, setProveedor] = useState({ nombre: '', identificacion: '', direccion: '', email: '' });

  const compra = compras.find((c) => c.id === compraId) ?? null;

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
      const res = await authFetch(`/api/liquidaciones-compra?companyId=${encodeURIComponent(companyId)}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar las liquidaciones de compra.');
      setLiquidaciones(json.liquidaciones ?? []);
      setCompras(json.compras ?? []);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    } finally {
      setLoading(false);
    }
  }, [authFetch, companyId, toast, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const elegirCompra = (id: string) => {
    setCompraId(id);
    const c = compras.find((x) => x.id === id);
    if (!c) return;
    setProveedor({ nombre: c.proveedorNombre, identificacion: c.proveedorIdentificacion, direccion: c.proveedorDireccion, email: c.proveedorEmail });
    if (fecha < c.fecha) setFecha(c.fecha);
  };

  const emitir = async (liquidacionId: string) => {
    const response = await authFetch(`/api/liquidaciones-compra/${liquidacionId}/emitir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const detalle = Array.isArray(result?.mensajes) && result.mensajes.length ? `\n${result.mensajes.join('\n')}` : '';
      throw new Error(`${result?.error || 'No se pudo emitir la liquidación de compra.'}${detalle}`);
    }
    return result;
  };

  const avisoEmision = (result: any) =>
    toast({
      title: 'Liquidación de compra autorizada',
      description:
        `${result.numero} · Estado SRI: ${result.estadoSRI}.` +
        (result.compraVinculada ? ' La compra ya tiene este número de comprobante.' : '') +
        (result.correo?.status === 'sent' ? ' RIDE y XML enviados al proveedor.' : ''),
    });

  const errorEmision = (error: any) =>
    toast({ variant: 'destructive', title: 'Error al emitir', description: <span className="whitespace-pre-line">{error.message}</span>, duration: 20000 });

  const guardar = async (conEmision: boolean) => {
    if (!companyId || !user || !compra) return;
    setSaving(true);
    try {
      const response = await authFetch('/api/liquidaciones-compra', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          compraId,
          fecha,
          proveedorNombre: proveedor.nombre.trim(),
          proveedorIdentificacion: proveedor.identificacion.trim(),
          proveedorDireccion: proveedor.direccion.trim() || undefined,
          proveedorEmail: proveedor.email.trim() || undefined,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar la liquidación de compra.');
      if (conEmision) {
        try {
          avisoEmision(await emitir(result.liquidacionId));
        } catch (error: any) {
          errorEmision(error);
        }
      } else {
        toast({ title: 'Borrador guardado', description: `${result.numero}. Usa "Emitir SRI" para enviarla.` });
      }
      setCompraId('');
      setProveedor({ nombre: '', identificacion: '', direccion: '', email: '' });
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

  const emitirDesdeLista = (l: Liquidacion) =>
    conTrabajo(l.id, async () => {
      try {
        avisoEmision(await emitir(l.id));
      } catch (error: any) {
        errorEmision(error);
      }
      await loadData();
    });

  const descargar = (l: Liquidacion, tipo: 'ride' | 'xml') =>
    conTrabajo(l.id, async () => {
      const response = await authFetch(`/api/liquidaciones-compra/${l.id}/${tipo}?companyId=${encodeURIComponent(companyId!)}`);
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
        link.download = `liquidacion-compra-${l.numero}.xml`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  const enviarCorreo = (l: Liquidacion) => {
    const destino = window.prompt('Enviar RIDE y XML a:', l.correo?.destinatario || l.proveedorEmail || '');
    if (!destino) return;
    void conTrabajo(l.id, async () => {
      const response = await authFetch(`/api/liquidaciones-compra/${l.id}/enviar-correo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, to: destino.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) toast({ variant: 'destructive', title: 'No se envió', description: result?.error });
      else toast({ title: 'Liquidación enviada', description: `RIDE y XML enviados a ${destino.trim()}.` });
      await loadData();
    });
  };

  const eliminar = (l: Liquidacion) => {
    if (!window.confirm(`¿Eliminar la liquidación de compra ${l.numero}?`)) return;
    void conTrabajo(l.id, async () => {
      const response = await authFetch(`/api/liquidaciones-compra/${l.id}/delete`, {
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
    if (!term) return liquidaciones;
    return liquidaciones.filter((l) =>
      [l.numero, l.proveedorNombre, l.proveedorIdentificacion].filter(Boolean).some((v) => v.toLowerCase().includes(term))
    );
  }, [liquidaciones, searchTerm]);

  const sriBadge = (l: Liquidacion) => {
    const estado = String(l.estadoSRI || 'No enviado').toUpperCase();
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
        <Badge className={clase}>{l.estadoSRI || 'No enviado'}</Badge>
        {l.sriProximoReintento && (
          <p className="mt-1 text-xs text-muted-foreground">
            Reintento automático{' '}
            {new Date(l.sriProximoReintento).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Guayaquil' })}
          </p>
        )}
      </div>
    );
  };

  const bloqueada = !compra || Boolean(compra.problema) || Boolean(compra.liquidacionEnCursoId);

  return (
    <div className="flex h-full flex-col space-y-6 p-6">
      <div className="flex items-center gap-3">
        <SidebarTrigger className="md:hidden" />
        <div>
          <h1 className="text-3xl font-bold">Liquidaciones de compra</h1>
          <p className="text-muted-foreground">Comprobante que emites tú cuando el vendedor no puede darte factura.</p>
        </div>
      </div>

      <Alert>
        <FileSignature className="h-4 w-4" />
        <AlertTitle>Primero registra la compra</AlertTitle>
        <AlertDescription>
          Registra la compra en <Link href="/compras" className="underline">Compras</Link> (inventario y asiento) sin número de factura, y
          aquí emite su liquidación. Al autorizarse, la compra toma el número del SRI y ya puedes retenerle.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>Nueva liquidación de compra</CardTitle>
          <CardDescription>Se arma con los productos, precios e IVA de la compra.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2 md:col-span-2">
              <Label>Compra *</Label>
              <Select value={compraId} onValueChange={elegirCompra}>
                <SelectTrigger>
                  <SelectValue placeholder={compras.length ? 'Seleccione la compra' : 'No hay compras sin comprobante'} />
                </SelectTrigger>
                <SelectContent>
                  {compras.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.fecha} · {c.proveedorNombre} · {formatCurrency(c.total)}
                      {c.numeroDocumento ? ` · ${c.numeroDocumento}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {compra?.problema && <p className="text-xs text-red-600">{compra.problema}</p>}
              {compra?.liquidacionEnCursoId && <p className="text-xs text-amber-700">Esta compra ya tiene una liquidación en proceso en el SRI.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="lc-fecha">Fecha de emisión</Label>
              <Input id="lc-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
          </div>

          {compra && (
            <>
              <div>
                <p className="mb-2 text-sm font-medium">Vendedor</p>
                <div className="grid gap-3 md:grid-cols-3">
                  <Input placeholder="Cédula, RUC o pasaporte *" value={proveedor.identificacion} onChange={(e) => setProveedor((p) => ({ ...p, identificacion: e.target.value.trim() }))} />
                  <Input className="md:col-span-2" placeholder="Nombres y apellidos *" value={proveedor.nombre} onChange={(e) => setProveedor((p) => ({ ...p, nombre: e.target.value }))} />
                  <Input className="md:col-span-2" placeholder="Dirección (opcional)" value={proveedor.direccion} onChange={(e) => setProveedor((p) => ({ ...p, direccion: e.target.value }))} />
                  <Input type="email" placeholder="Correo (para enviarle la liquidación)" value={proveedor.email} onChange={(e) => setProveedor((p) => ({ ...p, email: e.target.value }))} />
                </div>
              </div>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Producto o servicio</TableHead>
                      <TableHead className="text-right">Cantidad</TableHead>
                      <TableHead className="text-right">Precio</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {compra.items.map((it, i) => (
                      <TableRow key={i}>
                        <TableCell>{it.descripcion}</TableCell>
                        <TableCell className="text-right">{it.cantidad}</TableCell>
                        <TableCell className="text-right">{formatCurrency(it.precio)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="flex justify-end gap-6 border-t px-4 py-2 text-sm font-semibold">
                  <span>Total con IVA</span>
                  <span>{formatCurrency(compra.total)}</span>
                </div>
              </div>
            </>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => guardar(false)} disabled={saving || bloqueada}>
              Guardar borrador
            </Button>
            <Button onClick={() => guardar(true)} disabled={saving || bloqueada} className="bg-[#1e61f0] hover:bg-[#1e61f0]/90">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Guardar y emitir al SRI
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <CardTitle>Liquidaciones emitidas</CardTitle>
            <CardDescription>{liquidaciones.length} registradas</CardDescription>
          </div>
          <div className="relative w-full md:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Buscar número o vendedor" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando…
            </div>
          ) : filtradas.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No hay liquidaciones de compra.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Vendedor</TableHead>
                    <TableHead>Productos</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>SRI</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtradas.map((l) => {
                    const autorizada = String(l.estadoSRI).toUpperCase() === 'AUTORIZADO';
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="font-medium whitespace-nowrap">{l.numero}</TableCell>
                        <TableCell className="whitespace-nowrap">{l.fechaEmision}</TableCell>
                        <TableCell>
                          {l.proveedorNombre}
                          <p className="text-xs text-muted-foreground">{l.proveedorIdentificacion}</p>
                        </TableCell>
                        <TableCell className="max-w-xs truncate text-sm">{l.items.map((x) => `${x.cantidad} ${x.descripcion}`).join(' · ')}</TableCell>
                        <TableCell className="text-right font-semibold">{formatCurrency(l.total)}</TableCell>
                        <TableCell>{sriBadge(l)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!autorizada && (
                              <Button size="sm" variant="outline" disabled={trabajando === l.id} onClick={() => void emitirDesdeLista(l)}>
                                {trabajando === l.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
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
                                    <DropdownMenuItem onClick={() => void descargar(l, 'ride')}>
                                      <FileDown className="mr-2 h-4 w-4" />
                                      Ver RIDE (PDF)
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => void descargar(l, 'xml')}>
                                      <FileCode2 className="mr-2 h-4 w-4" />
                                      Descargar XML autorizado
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => enviarCorreo(l)}>
                                      <Mail className="mr-2 h-4 w-4" />
                                      {l.correo?.estado === 'enviado' ? 'Reenviar por correo' : 'Enviar por correo'}
                                    </DropdownMenuItem>
                                  </>
                                ) : (
                                  <DropdownMenuItem onClick={() => eliminar(l)} className="text-red-600">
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
