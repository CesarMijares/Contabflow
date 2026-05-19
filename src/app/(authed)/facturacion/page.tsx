'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Calendar } from '@/components/ui/calendar';
import {
  Plus,
  Search,
  Send,
  MoreVertical,
  FileText,
  FileUp,
  Loader2,
  Trash2,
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
import { Separator } from '@/components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { LocalScannerButton } from '@/components/documents/local-scanner-button';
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

type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  email: string;
  telefono?: string;
  direccion?: string;
};

type Producto = {
  id: string;
  codigo_principal: string;
  nombre: string;
  precio_unitario: number;
  tarifa_iva?: string;
  info_adicional?: string;
};

type Empresa = {
  name?: string;
  legalName?: string;
  ruc?: string;
  direccion?: string;
  sriIssuer?: {
    razon_social?: string;
    nombre_comercial?: string;
    direccion_matriz?: string;
  };
  country?: string;
  currency?: string;
};

type Factura = {
  id: string;
  numero: string;
  clienteNombre: string;
  clienteIdentificacion: string;
  fechaEmision: string;
  total: number;
  estado: 'Borrador' | 'Emitida';
  estadoPago: 'Pendiente' | 'Pagada' | 'Anulada';
  estadoSRI: 'No enviado' | 'Pendiente' | 'Autorizado' | 'Anulado';
  documentoFuenteNombre?: string | null;
  documentoFuentePathname?: string | null;
};

type FacturaItem = {
  id: string;
  productoId: string;
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  tarifaIva: number;
};

const FORMAS_PAGO = [
  'SIN UTILIZACION DEL SISTEMA FINANCIERO',
  'CON UTILIZACION DEL SISTEMA FINANCIERO',
  'OTROS CON UTILIZACION DE TERCEROS',
] as const;

const EMPTY_ITEM = (): FacturaItem => ({
  id: crypto.randomUUID(),
  productoId: '__manual__',
  codigo: '',
  descripcion: '',
  cantidad: 1,
  precioUnitario: 0,
  descuento: 0,
  tarifaIva: 15,
});

type SourceDocumentData = {
  url: string | null;
  pathname: string | null;
  nombre: string | null;
  contentType: string | null;
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('es-EC', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`));

const normalizeIva = (tarifa?: string) => {
  const parsed = Number.parseFloat(tarifa ?? '');
  if (Number.isFinite(parsed)) {
    return parsed;
  }

  return 0;
};

type PeriodFilter = 'ALL' | 'TODAY' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';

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
  const [fechaEmision, setFechaEmision] = useState(new Date().toISOString().slice(0, 10));
  const [formaPago, setFormaPago] = useState<(typeof FORMAS_PAGO)[number]>(FORMAS_PAGO[1]);
  const [observaciones, setObservaciones] = useState('');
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
    setFechaEmision(new Date().toISOString().slice(0, 10));
    setFormaPago(FORMAS_PAGO[1]);
    setObservaciones('');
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

  const handleSave = async () => {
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
          formaPago,
          observaciones: observaciones.trim(),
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

      toast({
        title: 'Factura guardada y contabilizada',
        description: `${result.numero} generó asiento automático ${result.entryId}.`,
      });

      setIsCreateModalOpen(false);
      resetForm();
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
        throw new Error(result.error || 'No se pudo emitir la factura.');
      }

      toast({
        title: 'Factura emitida',
        description: `Estado SRI: ${result.estadoSRI}`,
      });

      await loadData();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al emitir',
        description: error.message || 'No se pudo emitir la factura al SRI.',
      });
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
                              <Badge variant={factura.estadoSRI === 'Autorizado' ? 'default' : 'outline'}>
                                {factura.estadoSRI}
                              </Badge>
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

      <Dialog open={isCreateModalOpen} onOpenChange={setIsCreateModalOpen}>
        <DialogContent className="flex max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-7xl flex-col overflow-hidden p-0 sm:max-h-[calc(100vh-48px)] sm:w-[calc(100vw-48px)]">
          <DialogHeader className="shrink-0 px-4 pb-4 pt-5 sm:px-6 sm:pt-6">
            <DialogTitle className="font-headline text-2xl">Nueva Factura</DialogTitle>
            <DialogDescription>
              Guarda una factura real en la base de datos. La emisión al SRI queda fuera de esta pantalla hasta tener backend dedicado.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-4 pb-4 sm:px-6 sm:pb-6">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-5">
              <div className="space-y-4 md:col-span-3">
                <Card className="overflow-hidden border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                    <CardTitle>Detalle de la Factura</CardTitle>
                    <CardDescription>
                      Puedes seleccionar productos reales o escribir una línea manual.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="overflow-x-auto rounded-md border">
                      <Table className="min-w-[1050px]">
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-[240px]">Producto</TableHead>
                            <TableHead>Descripción</TableHead>
                            <TableHead className="w-[130px]">Cant.</TableHead>
                            <TableHead className="w-[150px]">P. Unit.</TableHead>
                            <TableHead className="w-[120px]">IVA %</TableHead>
                            <TableHead className="w-[130px]">Desc. %</TableHead>
                            <TableHead className="w-[56px]" />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {items.map((item) => (
                            <TableRow key={item.id}>
                              <TableCell className="w-[240px] min-w-[240px]">
                                <SearchableSelect
                                  value={item.productoId}
                                  onValueChange={(value) => updateItem(item.id, { productoId: value })}
                                  placeholder="Seleccionar producto..."
                                  searchPlaceholder="Buscar producto..."
                                  emptyMessage="No se encontraron productos."
                                  items={[
                                    { value: '__manual__', label: 'Línea manual', keywords: 'manual' },
                                    ...productos.map((producto) => ({
                                      value: producto.id,
                                      label: `${producto.codigo_principal} - ${producto.nombre}`,
                                      description: formatCurrency(producto.precio_unitario),
                                      keywords: `${producto.codigo_principal} ${producto.nombre}`,
                                    })),
                                  ]}
                                />
                              </TableCell>
                              <TableCell className="w-[280px] min-w-[280px]">
                                <Input
                                  value={item.descripcion}
                                  onChange={(event) =>
                                    updateItem(item.id, { descripcion: event.target.value })
                                  }
                                  placeholder="Descripción de la línea"
                                />
                              </TableCell>
                              <TableCell className="w-[130px] min-w-[130px]">
                                <Input
                                  className="min-w-[110px] text-right"
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={item.cantidad}
                                  onChange={(event) =>
                                    updateItem(item.id, {
                                      cantidad: Number.parseFloat(event.target.value) || 0,
                                    })
                                  }
                                />
                              </TableCell>
                              <TableCell className="w-[150px] min-w-[150px]">
                                <Input
                                  className="min-w-[130px] text-right"
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.precioUnitario}
                                  onChange={(event) =>
                                    updateItem(item.id, {
                                      precioUnitario: Number.parseFloat(event.target.value) || 0,
                                    })
                                  }
                                />
                              </TableCell>
                              <TableCell className="w-[120px] min-w-[120px]">
                                <Input
                                  className="min-w-[100px] text-right"
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.tarifaIva}
                                  onChange={(event) =>
                                    updateItem(item.id, {
                                      tarifaIva: Number.parseFloat(event.target.value) || 0,
                                    })
                                  }
                                />
                              </TableCell>
                              <TableCell className="w-[130px] min-w-[130px]">
                                <Input
                                  className="min-w-[110px] text-right"
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.01"
                                  value={item.descuento}
                                  onChange={(event) =>
                                    updateItem(item.id, {
                                      descuento: Number.parseFloat(event.target.value) || 0,
                                    })
                                  }
                                />
                              </TableCell>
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
                    </div>
                    <Button variant="link" className="p-0" onClick={addItem}>
                      <Plus className="mr-2 h-4 w-4" />
                      Añadir línea
                    </Button>
                  </CardContent>
                </Card>

                <Card className="overflow-hidden border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                    <CardTitle>Información Adicional</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="fecha-emision">Fecha de emisión</Label>
                        <Input
                          id="fecha-emision"
                          type="date"
                          value={fechaEmision}
                          onChange={(event) => setFechaEmision(event.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="forma-pago">Forma de pago</Label>
                        <Select value={formaPago} onValueChange={(value) => setFormaPago(value as (typeof FORMAS_PAGO)[number])}>
                          <SelectTrigger id="forma-pago">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {FORMAS_PAGO.map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="mt-4 space-y-2">
                      <Label htmlFor="observaciones">Observaciones</Label>
                      <Textarea
                        id="observaciones"
                        value={observaciones}
                        onChange={(event) => setObservaciones(event.target.value)}
                        placeholder="Observaciones internas o información complementaria"
                        rows={4}
                      />
                    </div>
                    <div className="mt-4 space-y-2">
                      <Label>Documento fuente</Label>
                      <div className="flex flex-col gap-3 rounded-md border border-dashed p-3 sm:flex-row sm:items-center">
                        <label className="inline-flex w-fit cursor-pointer items-center rounded-[3px] border bg-background px-3 py-2 text-sm font-medium transition-colors hover:border-[#1e61f0] hover:bg-blue-50 hover:text-[#1e61f0]">
                          <FileUp className="mr-2 h-4 w-4" />
                          Adjuntar imagen/PDF
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,application/pdf"
                            className="sr-only"
                            onChange={(event) => handleSourceDocumentChange(event.target.files?.[0] ?? null)}
                          />
                        </label>
                        <LocalScannerButton
                          documentType="sales-invoice"
                          disabled={isSaving}
                          onScanned={handleSourceDocumentChange}
                        />
                        {sourceDocumentFile ? (
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{sourceDocumentFile.name}</p>
                            <p className="text-xs text-muted-foreground">
                              Se guardara como respaldo de la factura.
                            </p>
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            Recibe imagen o PDF hasta 10 MB. Queda preparado para documentos escaneados.
                          </p>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-4 md:col-span-2">
                <Card className="overflow-hidden border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                    <CardTitle className="text-lg">Datos del Emisor</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <p><strong>Razón Social:</strong> {empresa?.sriIssuer?.razon_social || empresa?.legalName || empresa?.name || 'No configurada'}</p>
                    <p><strong>RUC:</strong> {empresa?.ruc || 'No configurado'}</p>
                    <p><strong>Dirección:</strong> {empresa?.sriIssuer?.direccion_matriz || empresa?.direccion || 'No configurada'}</p>
                    <p><strong>Moneda:</strong> {empresa?.currency || 'USD'}</p>
                    <p><strong>País:</strong> {empresa?.country || 'EC'}</p>
                  </CardContent>
                </Card>

                <Card className="overflow-hidden border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                    <CardTitle className="text-lg">Datos del Cliente</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="cliente-select">Cliente</Label>
                      <SearchableSelect
                        value={clienteId}
                        onValueChange={setClienteId}
                        placeholder="Seleccionar cliente..."
                        searchPlaceholder="Buscar cliente..."
                        emptyMessage="No se encontraron clientes."
                        items={clientes.map((cliente) => ({
                          value: cliente.id,
                          label: cliente.nombre,
                          description: cliente.ruc || 'Sin identificación',
                          keywords: `${cliente.nombre} ${cliente.ruc ?? ''} ${cliente.email ?? ''}`,
                        }))}
                      />
                      {clientes.length === 0 && (
                        <p className="text-xs text-muted-foreground">
                          No hay clientes registrados. Crea clientes antes de facturar.
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label>Identificación</Label>
                      <Input value={selectedClient?.ruc ?? ''} readOnly placeholder="Sin identificar" />
                    </div>
                    <div className="space-y-2">
                      <Label>Dirección</Label>
                      <Input value={selectedClient?.direccion ?? ''} readOnly placeholder="Sin dirección" />
                    </div>
                    <div className="space-y-2">
                      <Label>Correo electrónico</Label>
                      <Input value={selectedClient?.email ?? ''} readOnly placeholder="Sin correo" />
                    </div>
                  </CardContent>
                </Card>

                <Card className="overflow-hidden border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                    <CardTitle className="text-lg">Totales</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span className="font-medium">{formatCurrency(totals.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Total descuento</span>
                      <span className="font-medium text-red-500">
                        {formatCurrency(totals.totalDescuento)}
                      </span>
                    </div>
                    <Separator />
                    <div className="flex justify-between">
                      <span>IVA</span>
                      <span className="font-medium">{formatCurrency(totals.iva)}</span>
                    </div>
                    <div className="flex justify-between text-base font-bold">
                      <span>Valor total</span>
                      <span className="text-primary">{formatCurrency(totals.total)}</span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>

          <DialogFooter className="shrink-0 border-t bg-background px-4 py-4 sm:px-6">
            <Button variant="outline" onClick={() => setIsCreateModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSave}
              disabled={isSaving || !activeCompanyId}
              className="bg-[#1e61f0] hover:bg-[#1e61f0]/90"
            >
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <Send className="mr-2 h-4 w-4" />
                  Guardar borrador
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}



