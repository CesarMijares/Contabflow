'use client';

import { SearchableSelect } from '@/components/ui/searchable-select';
import { fetchInvoicesForNotes } from '@/components/period-list';
import { useState, useEffect, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertCircle, ArrowLeft, Plus, Trash2, Save, FileText, Calculator, Download, Send, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';

interface Cliente {
  id: string;
  nombre: string;
  identificacion: string;
}

interface FacturaAutorizada {
  id: string;
  numero: string;
  clienteId: string | null;
  clienteIdentificacion: string;
  fechaEmision: string;
  total: number;
  notasCreditoTotal: number;
}

/** Tarifas de IVA que acepta el SRI. */
const TARIFAS_IVA = [15, 0, 5, 8, 12, 13, 14];

interface ItemNC {
  id: string;
  /** Producto del inventario (si la línea se cargó de la factura). */
  productoId?: string | null;
  /** Presentación con que se vendió; '' = unidad base. */
  presentacionId?: string;
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  iva: number;
  total: number;
}

function NuevaNotaCreditoForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [clienteSeleccionado, setClienteSeleccionado] = useState('');
  const [fecha, setFecha] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [motivo, setMotivo] = useState<string>('');
  const [concepto, setConcepto] = useState('');
  const [facturas, setFacturas] = useState<FacturaAutorizada[]>([]);
  const [facturaId, setFacturaId] = useState('');
  const [cargandoLineas, setCargandoLineas] = useState(false);
  const [notas, setNotas] = useState('');
  const [items, setItems] = useState<ItemNC[]>([
    {
      id: '1',
      codigo: '',
      descripcion: '',
      cantidad: 1,
      precioUnitario: 0,
      descuento: 0,
      iva: 15,
      total: 0,
    },
  ]);

  const loadClientes = useCallback(async () => {
    if (!userProfile?.activeCompanyId) return;
    if (!user) {
      setClientes([]);
      return;
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/clientes/list?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cargar los clientes');
      }

      setClientes(
        ((result?.clientes ?? []) as any[]).map((cliente) => ({
          id: String(cliente.id ?? ''),
          nombre: String(cliente.nombre ?? cliente.razon_social ?? ''),
          identificacion: String(cliente.identificacion ?? cliente.ruc ?? ''),
        }))
      );
    } catch (error) {
      console.error('Error cargando clientes:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudieron cargar los clientes',
      });
    }
  }, [toast, user, userProfile?.activeCompanyId]);

  const loadFacturas = useCallback(async () => {
    if (!userProfile?.activeCompanyId || !user) return;
    try {
      const token = await user.getIdToken();
      // Ítem 48: facturas de los últimos 12 meses (todas las páginas).
      const lista = await fetchInvoicesForNotes(userProfile.activeCompanyId, token);
      setFacturas(
        (lista as any[])
          .filter((f) => String(f.estadoSRI || '').toUpperCase() === 'AUTORIZADO')
          .map((f) => ({
            id: String(f.id),
            numero: String(f.numero),
            clienteId: f.clienteId ? String(f.clienteId) : null,
            clienteIdentificacion: String(f.clienteIdentificacion || ''),
            fechaEmision: String(f.fechaEmision || ''),
            total: Number(f.total || 0),
            notasCreditoTotal: Number(f.notasCreditoTotal || 0),
          }))
      );
    } catch (error) {
      console.error('Error cargando facturas:', error);
    }
  }, [user, userProfile?.activeCompanyId]);

  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadClientes();
      loadFacturas();
    }
  }, [loadClientes, loadFacturas, userProfile?.activeCompanyId]);

  // M-21: atajo «Anular con nota de crédito» desde la factura autorizada.
  useEffect(() => {
    const facturaParam = searchParams.get('facturaId') || '';
    if (!facturaParam || facturaId || !facturas.length) return;
    const f = facturas.find((x) => x.id === facturaParam);
    if (!f) return;
    if (f.clienteId) setClienteSeleccionado(f.clienteId);
    setFacturaId(f.id);
    setMotivo((prev) => prev || 'anulacion');
  }, [searchParams, facturas, facturaId]);

  const cliente = clientes.find((c) => c.id === clienteSeleccionado);
  // Facturas autorizadas del cliente elegido (por id o, en facturas antiguas, por identificación).
  const facturasCliente = facturas.filter(
    (f) => f.clienteId === clienteSeleccionado || (!!cliente?.identificacion && f.clienteIdentificacion === cliente.identificacion)
  );
  const facturaElegida = facturas.find((f) => f.id === facturaId);
  const disponible = facturaElegida ? Math.max(facturaElegida.total - facturaElegida.notasCreditoTotal, 0) : 0;

  const cargarLineasFactura = async () => {
    if (!facturaId || !user || !userProfile?.activeCompanyId) return;
    setCargandoLineas(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/facturacion/${facturaId}/detail?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo leer la factura');
      const lineas = ((result?.invoice?.items ?? []) as any[]).map((item, index) => {
        const linea: ItemNC = {
          id: `${Date.now()}-${index}`,
          productoId: item.productoId ? String(item.productoId) : null,
          presentacionId: String(item.presentacionId ?? ''),
          codigo: String(item.codigo || ''),
          descripcion: String(item.descripcion || ''),
          cantidad: Number(item.cantidad || 0),
          precioUnitario: Number(item.precioUnitario || 0),
          descuento: Number(item.descuento || 0),
          iva: Number(item.tarifaIva ?? 15),
          total: 0,
        };
        const base = linea.cantidad * linea.precioUnitario * (1 - linea.descuento / 100);
        linea.total = base + (base * linea.iva) / 100;
        return linea;
      });
      if (lineas.length) setItems(lineas);
      toast({ title: 'Líneas cargadas', description: 'Ajusta las cantidades o precios de lo que se acredita.' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    } finally {
      setCargandoLineas(false);
    }
  };

  const addItem = () => {
    setItems([
      ...items,
      {
        id: Date.now().toString(),
        codigo: '',
        descripcion: '',
        cantidad: 1,
        precioUnitario: 0,
        descuento: 0,
        iva: 15,
        total: 0,
      },
    ]);
  };

  const removeItem = (id: string) => {
    if (items.length > 1) setItems(items.filter((item) => item.id !== id));
  };

  const updateItem = (id: string, field: keyof ItemNC, value: any) => {
    setItems(
      items.map((item) => {
        if (item.id === id) {
          const updatedItem = { ...item, [field]: value };
          const subtotal = updatedItem.cantidad * updatedItem.precioUnitario;
          const descuento = (subtotal * updatedItem.descuento) / 100;
          const baseImponible = subtotal - descuento;
          updatedItem.total = baseImponible + (baseImponible * updatedItem.iva) / 100;
          return updatedItem;
        }
        return item;
      })
    );
  };

  const calcularTotales = () => {
    const subtotal = items.reduce((sum, item) => sum + item.cantidad * item.precioUnitario, 0);
    const descuentoTotal = items.reduce(
      (sum, item) => sum + (item.cantidad * item.precioUnitario * item.descuento) / 100,
      0
    );
    const baseImponible = subtotal - descuentoTotal;
    const ivaTotal = items.reduce((sum, item) => {
      const itemSubtotal = item.cantidad * item.precioUnitario;
      const itemDescuento = (itemSubtotal * item.descuento) / 100;
      return sum + ((itemSubtotal - itemDescuento) * item.iva) / 100;
    }, 0);
    return {
      subtotal,
      descuentoTotal,
      baseImponible,
      ivaTotal,
      total: baseImponible + ivaTotal,
    };
  };

  const totales = calcularTotales();

  const handleSubmit = async (emitir: boolean) => {
    if (!clienteSeleccionado || !facturaId || !motivo || !concepto.trim()) {
      toast({
        variant: 'destructive',
        title: 'Faltan datos',
        description: 'Elige el cliente, la factura autorizada, el motivo y describe la razón.',
      });
      return;
    }
    if (totales.total > disponible + 0.005) {
      toast({
        variant: 'destructive',
        title: 'Valor mayor al disponible',
        description: `Esta factura solo admite USD ${disponible.toFixed(2)} más en notas de crédito.`,
      });
      return;
    }
    if (!userProfile?.activeCompanyId || !user) return;

    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/notas-credito/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId: userProfile.activeCompanyId,
          fecha,
          facturaId,
          concepto,
          motivo,
          items: items.map((i) => ({
            productoId: i.productoId || null,
            presentacionId: i.presentacionId,
            codigo: i.codigo,
            descripcion: i.descripcion,
            cantidad: i.cantidad,
            precioUnitario: i.precioUnitario,
            descuento: i.descuento,
            tarifaIva: i.iva,
          })),
          notas,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar');

      if (emitir) {
        const emision = await fetch(`/api/notas-credito/${result.notaId}/emitir`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ companyId: userProfile.activeCompanyId }),
        });
        const emitido = await emision.json().catch(() => null);
        if (!emision.ok) {
          const detalle = Array.isArray(emitido?.mensajes) && emitido.mensajes.length ? `\n${emitido.mensajes.join('\n')}` : '';
          toast({
            variant: 'destructive',
            title: 'Guardada, pero el SRI no la autorizó',
            description: <span className="whitespace-pre-line">{`${emitido?.error || 'No se pudo emitir.'}${detalle}`}</span>,
            duration: 20000,
          });
        } else {
          toast({
            title: 'Nota de crédito autorizada',
            description:
              `${emitido.numero} · Estado SRI: ${emitido.estadoSRI}.` +
              (emitido.correo?.status === 'sent' ? ' RIDE y XML enviados al cliente.' : ''),
          });
        }
      } else {
        toast({ title: 'Borrador guardado', description: `${result.numero}. Usa "Emitir SRI" para enviarla.` });
      }
      router.push('/notas-credito');
    } catch (error: any) {
      console.error('Error guardando nota de crédito:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar',
      });
    } finally {
      setLoading(false);
    }
  };

  if (!userProfile?.activeCompanyId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Card className="w-96">
          <CardHeader>
            <AlertCircle className="mx-auto mb-4 h-12 w-12 text-yellow-500" />
            <CardTitle className="text-center">No hay empresa activa</CardTitle>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col space-y-6 p-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.push('/notas-credito')}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold">Nueva Nota de Crédito</h1>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Información General
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Fecha</Label>
                  <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Cliente *</Label>
                  <SearchableSelect
                    ariaLabel="Cliente"
                    placeholder="Seleccione cliente"
                    value={clienteSeleccionado}
                    onValueChange={(value) => {
                      setClienteSeleccionado(value);
                      setFacturaId('');
                    }}
                    items={clientes.map((c) => ({ value: c.id, label: c.nombre }))}
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Motivo *</Label>
                  <Select value={motivo} onValueChange={setMotivo}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccione motivo" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="devolucion">Devolución</SelectItem>
                      <SelectItem value="descuento">Descuento</SelectItem>
                      <SelectItem value="anulacion">Anulación</SelectItem>
                      <SelectItem value="error_facturacion">Error</SelectItem>
                      <SelectItem value="otro">Otro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Factura que se modifica *</Label>
                  <SearchableSelect
                    ariaLabel="Factura que se modifica"
                    disabled={!clienteSeleccionado}
                    placeholder={
                      !clienteSeleccionado
                        ? 'Primero elige el cliente'
                        : facturasCliente.length
                          ? 'Seleccione la factura autorizada'
                          : 'El cliente no tiene facturas autorizadas'
                    }
                    searchPlaceholder="Número o fecha…"
                    value={facturaId}
                    onValueChange={setFacturaId}
                    items={facturasCliente.map((f) => ({ value: f.id, label: `${f.numero} · ${f.fechaEmision} · $${f.total.toFixed(2)}` }))}
                  />
                </div>
              </div>

              {facturaElegida && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  <span>
                    Disponible para acreditar: <strong>${disponible.toFixed(2)}</strong>
                    {facturaElegida.notasCreditoTotal > 0 && (
                      <span className="text-muted-foreground"> (ya acreditado ${facturaElegida.notasCreditoTotal.toFixed(2)})</span>
                    )}
                  </span>
                  <Button type="button" size="sm" variant="outline" onClick={cargarLineasFactura} disabled={cargandoLineas}>
                    {cargandoLineas ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                    Cargar líneas de la factura
                  </Button>
                </div>
              )}

              {(motivo === 'devolucion' || motivo === 'anulacion') && (
                <p className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                  Al autorizarse, las líneas que vienen de productos de la factura regresan al inventario. No se puede
                  devolver más cantidad de la vendida.
                </p>
              )}

              <div className="space-y-2">
                <Label>Razón de la modificación *</Label>
                <Input
                  placeholder="Descripción"
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Calculator className="h-5 w-5" />
                  Items
                </CardTitle>
                <Button onClick={addItem} size="sm">
                  <Plus className="mr-2 h-4 w-4" />
                  Agregar
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Descripción</TableHead>
                    <TableHead>Cant</TableHead>
                    <TableHead>Precio</TableHead>
                    <TableHead>Desc%</TableHead>
                    <TableHead>IVA%</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <Input
                          placeholder="Descripción"
                          value={item.descripcion}
                          onChange={(e) => updateItem(item.id, 'descripcion', e.target.value)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="1"
                          value={item.cantidad}
                          onChange={(e) => updateItem(item.id, 'cantidad', parseFloat(e.target.value) || 0)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.precioUnitario}
                          onChange={(e) =>
                            updateItem(item.id, 'precioUnitario', parseFloat(e.target.value) || 0)
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          value={item.descuento}
                          onChange={(e) => updateItem(item.id, 'descuento', parseFloat(e.target.value) || 0)}
                        />
                      </TableCell>
                      <TableCell>
                        <Select value={String(item.iva)} onValueChange={(value) => updateItem(item.id, 'iva', Number(value))}>
                          <SelectTrigger className="w-20">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {TARIFAS_IVA.map((tarifa) => (
                              <SelectItem key={tarifa} value={String(tarifa)}>
                                {tarifa}%
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="font-semibold">${item.total.toFixed(2)}</TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => removeItem(item.id)}
                          disabled={items.length === 1}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Notas</CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                placeholder="Notas adicionales"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={4}
              />
            </CardContent>
          </Card>
        </div>

        <Card className="sticky top-6">
          <CardHeader>
            <CardTitle>Resumen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal:</span>
                <span className="font-medium">${totales.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Descuento:</span>
                <span className="font-medium text-red-600">-${totales.descuentoTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Base:</span>
                <span className="font-medium">${totales.baseImponible.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">IVA:</span>
                <span className="font-medium">${totales.ivaTotal.toFixed(2)}</span>
              </div>
              <div className="border-t pt-3">
                <div className="flex justify-between">
                  <span className="text-lg font-semibold">Total:</span>
                  <span className="text-2xl font-bold text-primary">${totales.total.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-4">
              <Button
                className="w-full bg-gradient-to-r from-blue-600 to-blue-700"
                onClick={() => handleSubmit(true)}
                disabled={loading}
              >
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                {loading ? 'Procesando...' : 'Guardar y emitir al SRI'}
              </Button>
              <Button variant="outline" className="w-full" onClick={() => handleSubmit(false)} disabled={loading}>
                <Save className="mr-2 h-4 w-4" />
                Guardar borrador
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => router.push('/notas-credito')} disabled={loading}>
                Cancelar
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}


export default function NuevaNotaCreditoPage() {
  return (
    <Suspense fallback={null}>
      <NuevaNotaCreditoForm />
    </Suspense>
  );
}
