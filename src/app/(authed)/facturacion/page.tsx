'use client';

import { useCostCenter } from '@/components/cost-center-select';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import Link from 'next/link';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Calendar } from '@/components/ui/calendar';
import {
  Plus,
  Search,
  Send,
  MoreVertical,
  FileText,
  Loader2,
  Eye,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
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
import type { DateRange } from 'react-day-picker';

import {
  EMPTY_ITEM,
  PAGO_INICIAL,
  type PagoForm,
  formatCurrency,
  formatDate,
  normalizeIva,
  type Cliente,
  type Empresa,
  type Factura,
  type FacturaItem,
  type PeriodFilter,
  type Producto,
  type SourceDocumentData,
} from './_lib/invoice-utils';
import { CreateInvoiceDialog } from './_components/create-invoice-dialog';

export default function FacturacionPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const activeCompanyId = userProfile?.activeCompanyId;

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [emittingId, setEmittingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Todos' | Factura['estado']>('Todos');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('THIS_MONTH');
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  const [isPeriodPopoverOpen, setIsPeriodPopoverOpen] = useState(false);
  const [facturas, setFacturas] = useState<Factura[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [clienteId, setClienteId] = useState('');
  const [fechaEmision, setFechaEmision] = useState(hoyEcuador());
  const [formaPago, setFormaPago] = useState<PagoForm>(PAGO_INICIAL);
  const [observaciones, setObservaciones] = useState('');
  const costCenter = useCostCenter('sales');
  const [items, setItems] = useState<FacturaItem[]>([EMPTY_ITEM()]);
  const [sourceDocumentFile, setSourceDocumentFile] = useState<File | null>(null);

  const selectedClient = useMemo(
    () => clientes.find((cliente) => cliente.id === clienteId) ?? null,
    [clienteId, clientes]
  );

  const filteredFacturas = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const now = new Date();

    return facturas.filter((factura) => {
      const matchesSearch =
        !term ||
        [
          factura.numero,
          factura.clienteNombre,
          factura.clienteIdentificacion,
          factura.estado,
          factura.estadoPago,
          factura.estadoSRI,
        ]
          .join(' ')
          .toLowerCase()
          .includes(term);

      const matchesStatus = statusFilter === 'Todos' || factura.estado === statusFilter;
      const invoiceDate = new Date(`${factura.fechaEmision}T00:00:00`);
      const matchesPeriod = (() => {
        switch (periodFilter) {
          case 'TODAY':
            return isWithinInterval(invoiceDate, { start: startOfDay(now), end: endOfDay(now) });
          case 'THIS_MONTH':
            return isWithinInterval(invoiceDate, { start: startOfMonth(now), end: endOfMonth(now) });
          case 'THIS_YEAR':
            return isWithinInterval(invoiceDate, { start: startOfYear(now), end: endOfYear(now) });
          case 'CUSTOM':
            if (!customRange?.from) return true;
            return isWithinInterval(invoiceDate, {
              start: startOfDay(customRange.from),
              end: endOfDay(customRange.to ?? customRange.from),
            });
          case 'ALL':
          default:
            return true;
        }
      })();

      return matchesSearch && matchesStatus && matchesPeriod;
    });
  }, [facturas, searchTerm, statusFilter, periodFilter, customRange]);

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

  const totals = useMemo(() => {
    const subtotal = items.reduce((sum, item) => {
      const bruto = item.cantidad * item.precioUnitario;
      const descuento = bruto * (item.descuento / 100);
      return sum + (bruto - descuento);
    }, 0);

    const totalDescuento = items.reduce((sum, item) => {
      const bruto = item.cantidad * item.precioUnitario;
      return sum + bruto * (item.descuento / 100);
    }, 0);

    const iva = items.reduce((sum, item) => {
      const bruto = item.cantidad * item.precioUnitario;
      const base = bruto - bruto * (item.descuento / 100);
      return sum + base * (item.tarifaIva / 100);
    }, 0);

    return {
      subtotal,
      totalDescuento,
      iva,
      total: subtotal + iva,
    };
  }, [items]);

  const loadData = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setFacturas([]);
      setClientes([]);
      setProductos([]);
      setEmpresa(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/facturacion/list?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar la información de facturación.');
      }

      setFacturas(result.facturas ?? []);
      setClientes(result.clientes ?? []);
      setProductos(result.productos ?? []);
      setEmpresa(result.empresa ?? null);
    } catch (error: any) {
      console.error('Error cargando facturación:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo cargar la información de facturación.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [activeCompanyId, toast, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const resetForm = () => {
    setClienteId('');
    setFechaEmision(hoyEcuador());
    setFormaPago(PAGO_INICIAL);
    setObservaciones('');
    costCenter.reset();
    setItems([EMPTY_ITEM()]);
    setSourceDocumentFile(null);
  };

  const openCreateModal = () => {
    resetForm();
    setIsCreateModalOpen(true);
  };

  const updateItem = (itemId: string, patch: Partial<FacturaItem>) => {
    setItems((current) =>
      current.map((item) => {
        if (item.id !== itemId) {
          return item;
        }

        const next = { ...item, ...patch };
        const selectedProduct =
          patch.productoId && patch.productoId !== '__manual__'
            ? productos.find((product) => product.id === patch.productoId)
            : null;

        if (selectedProduct) {
          next.codigo = selectedProduct.codigo_principal;
          next.descripcion = selectedProduct.nombre;
          next.precioUnitario = Number(selectedProduct.precio_unitario ?? 0);
          next.tarifaIva = normalizeIva(selectedProduct.tarifa_iva);
        }

        if (patch.productoId === '__manual__') {
          next.codigo = '';
        }

        return next;
      })
    );
  };

  const addItem = () => {
    setItems((current) => [...current, EMPTY_ITEM()]);
  };

  const removeItem = (itemId: string) => {
    setItems((current) => (current.length > 1 ? current.filter((item) => item.id !== itemId) : current));
  };

  const handleSourceDocumentChange = (file: File | null) => {
    if (!file) {
      setSourceDocumentFile(null);
      return;
    }

    const isSupported = file.type.startsWith('image/') || file.type === 'application/pdf';
    if (!isSupported) {
      toast({
        variant: 'destructive',
        title: 'Archivo no valido',
        description: 'Adjunta una imagen JPG, PNG, WebP o PDF.',
      });
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: 'Documento demasiado pesado',
        description: 'El documento no debe superar 10 MB.',
      });
      return;
    }

    setSourceDocumentFile(file);
  };

  const uploadSourceDocument = async (token: string): Promise<SourceDocumentData> => {
    if (!sourceDocumentFile || !activeCompanyId) {
      return { url: null, pathname: null, nombre: null, contentType: null };
    }

    const uploadForm = new FormData();
    uploadForm.append('file', sourceDocumentFile);
    uploadForm.append('companyId', activeCompanyId);
    uploadForm.append('scope', 'sales-invoice');

    const uploadResponse = await fetch('/api/blob/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: uploadForm,
    });
    const uploadResult = await uploadResponse.json().catch(() => null);
    if (!uploadResponse.ok) {
      throw new Error(uploadResult?.error || 'No se pudo subir el documento de respaldo.');
    }

    return {
      url: String(uploadResult.downloadPath || ''),
      pathname: String(uploadResult.pathname || ''),
      nombre: sourceDocumentFile.name,
      contentType: String(uploadResult.contentType || sourceDocumentFile.type || ''),
    };
  };

  const handleSave = async (emitir = false) => {
    if (!activeCompanyId || !user) {
      return;
    }

    if (!selectedClient) {
      toast({
        variant: 'destructive',
        title: 'Cliente requerido',
        description: 'Selecciona un cliente real para guardar la factura.',
      });
      return;
    }

    const validItems = items.filter(
      (item) =>
        item.descripcion.trim() &&
        item.cantidad > 0 &&
        item.precioUnitario >= 0
    );

    if (validItems.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Detalle incompleto',
        description: 'Añade al menos una línea válida en la factura.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const token = await user.getIdToken();
      const documentoFuente = await uploadSourceDocument(token);
      const response = await fetch('/api/facturacion/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          cliente: {
            id: selectedClient.id,
            nombre: selectedClient.nombre,
            ruc: selectedClient.ruc,
            email: selectedClient.email,
            direccion: selectedClient.direccion ?? '',
          },
          fechaEmision,
          condicionPago: formaPago.condicion,
          medioPago: formaPago.medio,
          plazoDias: formaPago.condicion === 'credito' ? formaPago.plazoDias : null,
          observaciones: observaciones.trim(),
          ...costCenter.payload,
          subtotal: totals.subtotal,
          descuentoTotal: totals.totalDescuento,
          ivaTotal: totals.iva,
          total: totals.total,
          documentoFuente,
          items: validItems.map((item) => ({
            productoId: item.productoId === '__manual__' ? null : item.productoId,
            codigo: item.codigo.trim(),
            descripcion: item.descripcion.trim(),
            cantidad: item.cantidad,
            precioUnitario: item.precioUnitario,
            descuento: item.descuento,
            tarifaIva: item.tarifaIva,
            total:
              item.cantidad * item.precioUnitario * (1 - item.descuento / 100) * (1 + item.tarifaIva / 100),
          })),
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar la factura.');
      }

      setIsCreateModalOpen(false);
      resetForm();
      if (emitir && result.invoiceId) {
        // Se guarda y se envía al SRI en un solo paso; si el SRI falla, queda como borrador.
        await handleEmit(result.invoiceId);
        return;
      }
      toast({
        title: 'Borrador guardado',
        description: `${result.numero}. Se contabiliza y descuenta del inventario cuando el SRI lo autorice: usa "Emitir SRI".`,
      });
      await loadData();
    } catch (error: any) {
      console.error('Error guardando factura:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar la factura.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleEmit = async (invoiceId: string) => {
    if (!activeCompanyId || !user) {
      return;
    }

    setEmittingId(invoiceId);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/facturacion/${invoiceId}/emitir`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ companyId: activeCompanyId }),
      });

      const result = await response.json();
      if (!response.ok) {
        const detalle = Array.isArray(result.mensajes) && result.mensajes.length
          ? `\n${result.mensajes.join('\n')}`
          : '';
        throw new Error(`${result.error || 'No se pudo emitir la factura.'}${detalle}`);
      }

      toast({
        title: 'Factura emitida',
        description:
          `Estado SRI: ${result.estadoSRI}.` +
          (result.contabilizada ? ' Asiento y cuenta por cobrar registrados.' : '') +
          (result.correo?.status === 'sent'
            ? ' RIDE y XML enviados al cliente por correo.'
            : result.correo?.reason
              ? ` Correo no enviado: ${result.correo.reason}`
              : ''),
      });
      if (result.avisoFirma) {
        toast({
          title:
            result.avisoFirma.dias === 0
              ? 'Tu firma electrónica vence hoy'
              : `Tu firma electrónica vence en ${result.avisoFirma.dias} día${result.avisoFirma.dias === 1 ? '' : 's'}`,
          description: `Vence el ${result.avisoFirma.vence}. Renuévala y súbela en Configuración fiscal.`,
        });
      }

      await loadData();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al emitir',
        description: (
          <span className="whitespace-pre-line">{error.message || 'No se pudo emitir la factura al SRI.'}</span>
        ),
        duration: 20000,
      });
      await loadData();
    } finally {
      setEmittingId(null);
    }
  };

  const estadoBadge = (estado: Factura['estado']) => {
    if (estado === 'Emitida') {
      return <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Emitida</Badge>;
    }
    return <Badge variant="secondary">Borrador</Badge>;
  };

  const estadoPagoBadge = (estado: Factura['estadoPago']) => {
    if (estado === 'Pagada') {
      return <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Pagada</Badge>;
    }
    if (estado === 'Anulada') {
      return <Badge variant="destructive">Anulada</Badge>;
    }
    return <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100">Pendiente</Badge>;
  };

  return (
    <>
      <div className="flex h-full flex-col bg-background">
        <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
          <div className="flex items-center gap-4">
            <SidebarTrigger className="md:hidden" />
            <div className="flex flex-col">
              <h1 className="font-headline text-2xl font-semibold text-foreground">
                Facturación Electrónica
              </h1>
              <p className="text-sm text-muted-foreground">
                Gestiona facturas reales de tu empresa activa.
              </p>
            </div>
          </div>
          <Button
            onClick={openCreateModal}
            className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
            disabled={!activeCompanyId}
          >
            <Plus className="mr-2 h-4 w-4" />
            Nueva Factura
          </Button>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-7xl space-y-6">
            <Card className="overflow-hidden border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                <CardTitle>Listado de Facturas</CardTitle>
                <CardDescription>
                  Esta pantalla ya no usa datos demo. Solo muestra facturas guardadas en Firestore.
                </CardDescription>
                <div className="mt-4 flex flex-col items-center gap-4 md:flex-row">
                  <div className="relative w-full flex-grow">
                    <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Buscar por número, cliente o identificación..."
                      className="w-full pl-10"
                      value={searchTerm}
                      onChange={(event) => setSearchTerm(event.target.value)}
                    />
                  </div>
                  <div className="w-full md:max-w-xs">
                    <Select
                      value={statusFilter}
                      onValueChange={(value) => setStatusFilter(value as 'Todos' | Factura['estado'])}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Todos">Todos los estados</SelectItem>
                        <SelectItem value="Borrador">Borrador</SelectItem>
                        <SelectItem value="Emitida">Emitida</SelectItem>
                      </SelectContent>
                    </Select>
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
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <div className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Cargando facturas...
                  </div>
                ) : filteredFacturas.length > 0 ? (
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Número</TableHead>
                          <TableHead>Cliente</TableHead>
                          <TableHead>Fecha Emisión</TableHead>
                          <TableHead>Total</TableHead>
                          <TableHead>Estado</TableHead>
                          <TableHead>Pago</TableHead>
                          <TableHead>SRI</TableHead>
                          <TableHead className="text-right">Acciones</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredFacturas.map((factura) => (
                          <TableRow key={factura.id}>
                            <TableCell className="font-mono text-xs">{factura.numero}</TableCell>
                            <TableCell>
                              <div className="font-medium">{factura.clienteNombre}</div>
                              <div className="text-xs text-muted-foreground">{factura.clienteIdentificacion}</div>
                            </TableCell>
                            <TableCell>{formatDate(factura.fechaEmision)}</TableCell>
                            <TableCell className="font-semibold">{formatCurrency(factura.total)}</TableCell>
                            <TableCell>{estadoBadge(factura.estado)}</TableCell>
                            <TableCell>{estadoPagoBadge(factura.estadoPago)}</TableCell>
                            <TableCell>
                              <Badge variant={String(factura.estadoSRI || '').toUpperCase() === 'AUTORIZADO' ? 'default' : 'outline'}>
                                {factura.estadoSRI}
                              </Badge>
                              {factura.sriProximoReintento && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  Reintento automático{' '}
                                  {new Date(factura.sriProximoReintento).toLocaleTimeString('es-EC', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    timeZone: 'America/Guayaquil',
                                  })}
                                </p>
                              )}
                              {factura.sriRequiereRevision && !factura.sriProximoReintento && (
                                <p className="mt-1 text-xs font-medium text-destructive">Revisar: sin respuesta del SRI</p>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-2">
                                <Button asChild variant="outline" size="sm">
                                  <Link href={`/facturacion/${factura.id}`}>
                                    <Eye className="mr-2 h-4 w-4" />
                                    Ver
                                  </Link>
                                </Button>
                                {factura.estado === 'Borrador' ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleEmit(factura.id)}
                                    disabled={emittingId === factura.id}
                                  >
                                    {emittingId === factura.id ? (
                                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    ) : (
                                      <Send className="mr-2 h-4 w-4" />
                                    )}
                                    Emitir SRI
                                  </Button>
                                ) : (
                                  <Button variant="ghost" size="icon" disabled>
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-4 rounded-md border py-12 text-center">
                    <FileText className="h-10 w-10 text-muted-foreground" />
                    <div>
                      {facturas.length > 0 ? (
                        <>
                          <p className="font-medium text-foreground">No hay resultados para los filtros aplicados</p>
                          <p className="text-sm text-muted-foreground">
                            Ajusta la búsqueda, el estado o el período para encontrar facturas.
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-medium text-foreground">No hay facturas registradas</p>
                          <p className="text-sm text-muted-foreground">
                            Crea tu primera factura para empezar a poblar este módulo con datos reales.
                          </p>
                        </>
                      )}
                    </div>
                    {facturas.length > 0 ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setSearchTerm('');
                          setStatusFilter('Todos');
                          setPeriodFilter('THIS_MONTH');
                          setCustomRange(undefined);
                        }}
                      >
                        Limpiar filtros
                      </Button>
                    ) : (
                      <Button
                        onClick={openCreateModal}
                        className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                      >
                        <Plus className="mr-2 h-4 w-4" />
                        Nueva Factura
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </main>
      </div>

      <CreateInvoiceDialog
        costCenter={costCenter}
        open={isCreateModalOpen}
        onOpenChange={setIsCreateModalOpen}
        empresa={empresa}
        selectedClient={selectedClient}
        clientes={clientes}
        clienteId={clienteId}
        setClienteId={setClienteId}
        fechaEmision={fechaEmision}
        setFechaEmision={setFechaEmision}
        formaPago={formaPago}
        setFormaPago={setFormaPago}
        observaciones={observaciones}
        setObservaciones={setObservaciones}
        items={items}
        productos={productos}
        updateItem={updateItem}
        addItem={addItem}
        removeItem={removeItem}
        sourceDocumentFile={sourceDocumentFile}
        handleSourceDocumentChange={handleSourceDocumentChange}
        totals={totals}
        isSaving={isSaving}
        activeCompanyId={activeCompanyId}
        handleSave={() => handleSave(false)}
        handleSaveAndEmit={() => handleSave(true)}
      />
    </>
  );
}



