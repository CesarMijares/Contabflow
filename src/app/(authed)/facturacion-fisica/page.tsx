'use client';

import { ScanStatus, type EstadoLectura } from '@/components/scan-status';
import { useBarcodeScanner } from '@/hooks/use-barcode-scanner';
import { buscarPorCodigo, interpretarLectura } from '@/lib/barcode';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { CostCenterSelect, useCostCenter } from '@/components/cost-center-select';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Barcode,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { ProductImageThumbnail } from '@/components/product-image-thumbnail';
import { PresentationSelect } from '@/components/presentation-select';
import { presentationLabel, type Presentacion } from '@/lib/presentations';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { finalConsumerProblem, saleTotals } from '@/lib/pos-emision';
import { PosResult, type PosOutcome } from './_components/pos-result';

type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  telefono?: string;
  direccion?: string;
  email?: string;
};

type Emision = { electronica: boolean; serie: string; proxima: string; ambiente: string; empresa: string; ruc: string };
type MedioPago = 'efectivo' | 'tarjeta_credito' | 'tarjeta_debito' | 'transferencia';

type ProductoCatalogo = {
  id: string;
  codigo_principal: string;
  codigo_auxiliar?: string;
  codigo_barras?: string;
  nombre: string;
  categoria_nombre?: string;
  unidad_medida?: string;
  cantidad: number;
  precio_unitario: number;
  tarifa_iva?: string;
  es_servicio?: boolean;
  presentaciones?: Presentacion[];
  image_pathname?: string | null;
};

type PosConfig = {
  prefijo?: string;
  secuencial_actual?: number;
  iva_porcentaje?: number;
  descontar_inventario?: boolean;
  consumidor_final_nombre?: string;
};

type CartItem = {
  id: string;
  productId: string;
  codigo: string;
  nombre: string;
  unidad: string;
  /** Presentación elegida (H-05); vacío = unidad base. */
  presentacionId: string;
  factor: number;
  /** Existencia en la unidad base. */
  stock: number;
  imagePathname?: string | null;
  cantidad: number;
  precioUnitario: number;
  ivaPorcentaje: number;
};

const CONSUMIDOR_FINAL_ID = '__consumidor_final__';

const NUEVO_CLIENTE_ID = '__nuevo__';

const PAYMENT_METHODS = [
  { value: 'efectivo', label: 'Efectivo', icon: Banknote },
  { value: 'transferencia', label: 'Transferencia', icon: Banknote },
  { value: 'tarjeta_debito', label: 'Tarjeta de débito', icon: CreditCard },
  { value: 'tarjeta_credito', label: 'Tarjeta de crédito', icon: CreditCard },
] as const;

const DEFAULT_POS_CONFIG: Required<PosConfig> = {
  prefijo: 'POS-001-001',
  secuencial_actual: 0,
  iva_porcentaje: 15,
  descontar_inventario: true,
  consumidor_final_nombre: 'Consumidor Final',
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const getProductVatRate = (producto: ProductoCatalogo, defaultRate: number) => {
  const rawRate = String(producto.tarifa_iva ?? '').toUpperCase();
  if (rawRate === '0' || rawRate === 'NOO' || rawRate === 'EXE') return 0;
  const parsed = Number(rawRate);
  return Number.isFinite(parsed) ? parsed : defaultRate;
};

export default function PuntoVentaPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [productosCatalogo, setProductosCatalogo] = useState<ProductoCatalogo[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [posConfig, setPosConfig] = useState(DEFAULT_POS_CONFIG);
  const [clienteSeleccionado, setClienteSeleccionado] = useState(CONSUMIDOR_FINAL_ID);
  const [lectura, setLectura] = useState<EstadoLectura>(null);
  const [busqueda, setBusqueda] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const costCenter = useCostCenter('sales');
  const [paymentMethod, setPaymentMethod] = useState<MedioPago>('efectivo');
  const [emision, setEmision] = useState<Emision | null>(null);
  const [fecha, setFecha] = useState(() => hoyEcuador());
  const [nuevo, setNuevo] = useState({ identificacion: '', nombre: '', email: '' });
  const [aviso, setAviso] = useState('');
  const [resultado, setResultado] = useState<PosOutcome | null>(null);
  // Borrador de la venta en curso: si el SRI o la configuración fallan, se reintenta sobre el mismo.
  const borrador = useRef<{ venta: string; invoiceId: string } | null>(null);
  const [amountReceived, setAmountReceived] = useState(0);

  const getProductImageToken = useCallback(async () => {
    if (!user) throw new Error('No hay usuario autenticado');
    return user.getIdToken();
  }, [user]);

  const electronica = emision?.electronica !== false;
  const numeroVenta = electronica
    ? emision?.proxima ?? '…'
    : `${posConfig.prefijo}-${String(posConfig.secuencial_actual + 1).padStart(9, '0')}`;

  const selectedClient = useMemo(() => {
    if (clienteSeleccionado === CONSUMIDOR_FINAL_ID) {
      return {
        id: CONSUMIDOR_FINAL_ID,
        nombre: posConfig.consumidor_final_nombre,
        ruc: '9999999999999',
        direccion: 'N/A',
        telefono: '',
      } as Cliente;
    }

    return clientes.find((cliente) => cliente.id === clienteSeleccionado) ?? null;
  }, [clienteSeleccionado, clientes, posConfig.consumidor_final_nombre]);

  const loadData = useCallback(async () => {
    if (!companyId) {
      setIsLoadingData(false);
      return;
    }

    setIsLoadingData(true);
    try {
      if (!user) {
        setClientes([]);
        setProductosCatalogo([]);
        setPosConfig(DEFAULT_POS_CONFIG);
        return;
      }

      const token = await user.getIdToken();
      const response = await fetch(`/api/facturacion-fisica/data?companyId=${encodeURIComponent(companyId)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cargar datos POS.');
      }

      setPosConfig({ ...DEFAULT_POS_CONFIG, ...(result?.config ?? {}) } as Required<PosConfig>);
      setClientes((result?.clientes ?? []) as Cliente[]);
      setProductosCatalogo((result?.productos ?? []) as ProductoCatalogo[]);
      setEmision((result?.emision ?? null) as Emision | null);

    } catch (error) {
      console.error('Error cargando POS:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo cargar productos, clientes o cuentas contables.',
      });
    } finally {
      setIsLoadingData(false);
    }
  }, [companyId, toast, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const productosFiltrados = useMemo(() => {
    const term = normalize(busqueda.trim());
    return productosCatalogo
      .filter((producto) => {
        if (!term) return true;
        return (
          normalize(producto.nombre).includes(term) ||
          normalize(producto.codigo_principal).includes(term) ||
          normalize(producto.codigo_barras ?? '').includes(term) ||
          normalize(producto.categoria_nombre ?? '').includes(term)
        );
      })
      .slice(0, 30);
  }, [busqueda, productosCatalogo]);

  const addToCart = (producto: ProductoCatalogo, forma: Presentacion | null = null) => {
    if (posConfig.descontar_inventario && !producto.es_servicio && producto.cantidad <= 0) {
      toast({
        variant: 'destructive',
        title: 'Sin stock',
        description: `${producto.nombre} no tiene cantidad disponible.`,
      });
      return;
    }

    setCart((current) => {
      const existing = current.find((item) => item.productId === producto.id && item.presentacionId === (forma?.id ?? ''));
      if (existing) {
        return current.map((item) =>
          item.id === existing.id
            ? {
                ...item,
                cantidad: Math.min(item.cantidad + 1, posConfig.descontar_inventario ? item.stock / item.factor : item.cantidad + 1),
              }
            : item
        );
      }

      return [
        ...current,
        {
          id: crypto.randomUUID(),
          productId: producto.id,
          codigo: producto.codigo_principal,
          nombre: presentationLabel(producto.nombre, forma?.nombre),
          unidad: forma?.nombre ?? (producto.unidad_medida || 'unidad'),
          presentacionId: forma?.id ?? '',
          factor: forma?.factor ?? 1,
          stock: producto.es_servicio ? Number.MAX_SAFE_INTEGER : producto.cantidad,
          imagePathname: producto.image_pathname ?? null,
          cantidad: 1,
          precioUnitario: forma ? forma.precio : producto.precio_unitario,
          ivaPorcentaje: getProductVatRate(producto, posConfig.iva_porcentaje),
        },
      ];
    });
  };

  // Lector de código de barras (O-28).
  const leerCodigo = (raw: string) => {
    const lectura = interpretarLectura(raw);
    if (lectura.tipo === 'error') return setLectura({ tono: 'error', texto: lectura.mensaje });
    if (lectura.tipo === 'factura') {
      return setLectura({ tono: 'aviso', texto: 'Es la clave de una factura, no un producto.', enlace: { href: `/comprobantes-recibidos?clave=${lectura.clave}`, texto: 'Abrirla en Comprobantes recibidos' } });
    }
    const hallado = buscarPorCodigo(productosCatalogo, lectura.codigo);
    if (hallado === 'varios') return setLectura({ tono: 'error', texto: `Más de un producto usa el código ${lectura.codigo}. Elígelo en la lista.` });
    if (!hallado) return setLectura({ tono: 'aviso', texto: `Ningún producto tiene el código ${lectura.codigo}.`, enlace: { href: '/inventario', texto: 'Agregarlo en Inventario' } });
    const { producto, presentacion } = hallado;
    const nombre = presentationLabel(producto.nombre, presentacion?.nombre);
    const enCarrito = cart.filter((i) => i.productId === producto.id).reduce((s, i) => s + i.cantidad * i.factor, 0);
    if (posConfig.descontar_inventario && !producto.es_servicio && enCarrito + (presentacion?.factor ?? 1) > producto.cantidad) {
      return setLectura({ tono: 'error', texto: `No alcanza la existencia de ${nombre}: quedan ${producto.cantidad.toLocaleString('es-EC')} ${producto.unidad_medida || 'u'}.` });
    }
    addToCart(producto, presentacion);
    setLectura({ tono: 'ok', texto: `Agregado: ${nombre}, ${formatCurrency(presentacion ? presentacion.precio : producto.precio_unitario)}.` });
  };
  useBarcodeScanner(leerCodigo, !isLoadingData);

  const updateQuantity = (id: string, value: number) => {
    setCart((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const maxQuantity = posConfig.descontar_inventario ? item.stock / item.factor : Number.MAX_SAFE_INTEGER;
        return {
          ...item,
          cantidad: Math.max(0.01, Math.min(value, maxQuantity)),
        };
      })
    );
  };

  const updatePresentation = (id: string, presentacionId: string) => {
    setCart((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const producto = productosCatalogo.find((p) => p.id === item.productId);
        const forma = producto?.presentaciones?.find((p) => p.id === presentacionId);
        if (!producto) return item;
        return {
          ...item,
          presentacionId: forma?.id ?? '',
          factor: forma?.factor ?? 1,
          unidad: forma?.nombre ?? (producto.unidad_medida || 'unidad'),
          nombre: presentationLabel(producto.nombre, forma?.nombre),
          precioUnitario: forma ? forma.precio : producto.precio_unitario,
          cantidad: 1,
        };
      })
    );
  };

  const removeFromCart = (id: string) => {
    setCart((current) => current.filter((item) => item.id !== id));
  };

  // Mismo redondeo por línea que la factura: lo que se cobra es lo que autoriza el SRI.
  const { subtotal, iva, total } = useMemo(() => saleTotals(cart), [cart]);
  const change = Math.round((amountReceived - total) * 100) / 100;
  const problemaCliente = electronica && clienteSeleccionado === CONSUMIDOR_FINAL_ID ? finalConsumerProblem('9999999999999', total) : null;
  const isCashPaymentInvalid = paymentMethod === 'efectivo' && amountReceived < total;

  const resetSale = () => {
    setCart([]);
    setAmountReceived(0);
    setPaymentMethod('efectivo');
    setClienteSeleccionado(CONSUMIDOR_FINAL_ID);
    setBusqueda('');
    setLectura(null);
    setNuevo({ identificacion: '', nombre: '', email: '' });
    setAviso('');
    borrador.current = null;
  };

  const enviar = async (ruta: string, body: Record<string, unknown>) => {
    const token = await user?.getIdToken();
    const response = await fetch(ruta, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, ...body }),
    });
    return { ok: response.ok, json: await response.json().catch(() => null) };
  };

  /** El cliente elegido, o el nuevo ya guardado (si su identificación existe, se usa el que hay). */
  const clienteDeLaVenta = async (): Promise<Cliente> => {
    if (clienteSeleccionado !== NUEVO_CLIENTE_ID) {
      if (!selectedClient) throw new Error('Elige un cliente.');
      return selectedClient;
    }
    const ruc = nuevo.identificacion.trim();
    if (!/^\d{10}(\d{3})?$/.test(ruc)) throw new Error('Escribe la cédula (10 dígitos) o el RUC (13 dígitos).');
    if (!nuevo.nombre.trim()) throw new Error('Escribe el nombre del cliente.');
    const existente = clientes.find((c) => c.ruc === ruc);
    if (existente) {
      setClienteSeleccionado(existente.id);
      return existente;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(nuevo.email.trim())) throw new Error('Escribe el correo del cliente: ahí recibe su factura.');
    const datos = { nombre: nuevo.nombre.trim(), ruc, email: nuevo.email.trim(), tipoId: ruc.length === 13 ? 'ruc' : 'cedula' };
    const r = await enviar('/api/clientes/create', datos);
    if (!r.ok) throw new Error(r.json?.error || 'No se pudo guardar el cliente.');
    const creado: Cliente = { id: r.json.clientId, nombre: datos.nombre, ruc, email: datos.email, direccion: '' };
    setClientes((actuales) => [...actuales, creado].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
    setClienteSeleccionado(creado.id);
    return creado;
  };

  const venderConFactura = async () => {
    const cliente = await clienteDeLaVenta();
    const venta = {
      canal: 'pos',
      cliente,
      fechaEmision: fecha,
      condicionPago: 'contado',
      medioPago: paymentMethod,
      montoRecibido: paymentMethod === 'efectivo' ? amountReceived : total,
      ...costCenter.payload,
      items: cart.map((item) => ({
        productoId: item.productId,
        presentacionId: item.presentacionId,
        codigo: item.codigo,
        descripcion: item.nombre,
        cantidad: item.cantidad,
        precioUnitario: item.precioUnitario,
        descuento: 0,
        tarifaIva: item.ivaPorcentaje,
      })),
    };
    const huella = JSON.stringify(venta);
    const base = {
      fecha,
      cliente: cliente.nombre,
      identificacion: cliente.ruc,
      email: cliente.email ?? '',
      medio: PAYMENT_METHODS.find((m) => m.value === paymentMethod)!.label,
      cuenta: paymentMethod === 'efectivo' ? 'Caja' : 'Bancos',
      recibido: paymentMethod === 'efectivo' ? amountReceived : 0,
      items: cart.map((i) => ({ nombre: i.nombre, cantidad: i.cantidad, total: Math.round(i.cantidad * i.precioUnitario * 100) / 100 })),
      subtotal,
      iva,
      total,
    };
    setResultado({ ...base, estado: 'guardando' });
    let invoiceId = borrador.current?.venta === huella ? borrador.current.invoiceId : '';
    if (!invoiceId) {
      const creada = await enviar('/api/facturacion/create', venta);
      if (!creada.ok) throw new Error(creada.json?.error || 'No se pudo guardar la venta.');
      invoiceId = String(creada.json.invoiceId);
      borrador.current = { venta: huella, invoiceId };
    }
    setResultado({ ...base, estado: 'enviando', invoiceId });
    const r = await enviar(`/api/facturacion/${invoiceId}/emitir`, {});
    if (r.ok) {
      setResultado({ ...base, estado: 'autorizada', invoiceId, numero: r.json.numero, claveAcceso: r.json.claveAcceso, contabilizada: r.json.contabilizada !== false });
      resetSale();
      await loadData();
      return;
    }
    // Sin estadoSRI no llegó a enviarse (configuración, stock…): se corrige y se reintenta.
    if (!r.json?.estadoSRI) throw new Error(r.json?.error || 'No se pudo emitir la factura.');
    if (r.json.reintentoAutomatico) {
      setResultado({ ...base, estado: 'pendiente', invoiceId });
      resetSale();
      await loadData();
      return;
    }
    borrador.current = null;
    setResultado({ ...base, estado: 'rechazada', invoiceId, motivos: Array.isArray(r.json.mensajes) ? r.json.mensajes : [r.json.error] });
    await loadData();
  };

  const venderConNota = async () => {
    const r = await enviar('/api/facturacion-fisica/create', {
      cliente: await clienteDeLaVenta(),
      fechaEmision: fecha,
      paymentMethod,
      ...costCenter.payload,
      amountReceived: paymentMethod === 'efectivo' ? amountReceived : total,
      items: cart,
    });
    if (!r.ok) throw new Error(r.json?.error || 'No se pudo registrar la venta POS.');
    toast({ title: 'Venta registrada', description: `Se registró la venta ${r.json.numero || numeroVenta} y el asiento ${r.json.entryId}.` });
    resetSale();
    await loadData();
  };

  const handleFinalizarVenta = async () => {
    if (!companyId || !user) return;
    if (cart.length === 0 || total <= 0) return setAviso('Agrega al menos un producto al carrito.');
    if (problemaCliente) return setAviso('Identifica al cliente para continuar.');
    if (isCashPaymentInvalid) return setAviso('El efectivo recibido no alcanza para el total.');
    setAviso('');
    setIsSubmitting(true);
    try {
      await (electronica ? venderConFactura() : venderConNota());
    } catch (error) {
      setResultado(null);
      setAviso(error instanceof Error ? error.message : 'No se pudo registrar la venta.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Punto de venta
            </h1>
            <p className="text-sm text-muted-foreground">
              {electronica ? `Factura electrónica · punto de emisión ${emision?.serie ?? '…'}${emision?.ambiente === 'pruebas' ? ' · ambiente de pruebas' : ''}` : 'Nota de venta (negocio popular)'}
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="grid gap-6 xl:grid-cols-[1fr_460px]">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div>
                    <CardTitle>Catálogo de productos</CardTitle>
                    <CardDescription>
                      Busca por código, nombre o categoría y agrega productos al carrito.
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="w-fit">
                    <Barcode className="mr-2 h-4 w-4" />
                    Próxima: {numeroVenta}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="relative mb-4">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={busqueda}
                    onChange={(event) => setBusqueda(event.target.value)}
                    onKeyDown={(event) => {
                      // Código escrito a mano: Enter lo agrega si es exacto.
                      const lectura = interpretarLectura(busqueda);
                      if (event.key !== 'Enter' || lectura.tipo !== 'producto' || !buscarPorCodigo(productosCatalogo, lectura.codigo)) return;
                      event.preventDefault();
                      setBusqueda('');
                      leerCodigo(lectura.codigo);
                    }}
                    placeholder="Buscar producto por código, nombre o categoría…"
                    className="pl-9"
                  />
                </div>
                <div className="mb-4">
                  <ScanStatus estado={lectura} ayuda="Pasa el lector por el código de barras: el producto se agrega solo." />
                </div>

                {isLoadingData ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    {[...Array(6)].map((_, index) => (
                      <div key={index} className="h-28 rounded-md border bg-muted/40" />
                    ))}
                  </div>
                ) : productosFiltrados.length === 0 ? (
                  <Alert>
                    <ShoppingCart className="h-4 w-4" />
                    <AlertTitle>Sin productos</AlertTitle>
                    <AlertDescription>
                      No hay productos disponibles para la busqueda actual.
                    </AlertDescription>
                  </Alert>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                    {productosFiltrados.map((producto) => {
                      const sinStock = posConfig.descontar_inventario && !producto.es_servicio && producto.cantidad <= 0;
                      return (
                        <button
                          key={producto.id}
                          type="button"
                          onClick={() => {
                            setLectura(null);
                            addToCart(producto);
                          }}
                          disabled={sinStock}
                          className={cnProductCard(sinStock)}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-3 text-left">
                              <ProductImageThumbnail
                                companyId={companyId}
                                pathname={producto.image_pathname}
                                alt={producto.nombre}
                                getToken={getProductImageToken}
                              />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-950">{producto.nombre}</p>
                                <p className="text-xs text-muted-foreground">{producto.codigo_principal}</p>
                              </div>
                            </div>
                            <span className="text-sm font-bold text-[#1e61f0]">
                              {formatCurrency(producto.precio_unitario)}
                            </span>
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                            <span className="truncate text-muted-foreground">
                              {producto.categoria_nombre || 'Sin categoría'}
                            </span>
                            <span className={sinStock ? 'font-semibold text-red-600' : 'font-medium text-green-700'}>
                              {producto.es_servicio
                                ? 'Servicio'
                                : `Stock: ${producto.cantidad.toLocaleString('es-EC')} ${producto.unidad_medida || 'u'}`}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Cliente y pago</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="pos-fecha">Fecha de la venta</Label>
                  <Input id="pos-fecha" type="date" value={fecha} max={hoyEcuador()} onChange={(event) => setFecha(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Cliente</Label>
                  <SearchableSelect
                    ariaLabel="Cliente"
                    searchPlaceholder="Nombre, cédula o RUC…"
                    value={clienteSeleccionado}
                    onValueChange={setClienteSeleccionado}
                    items={[
                      { value: CONSUMIDOR_FINAL_ID, label: posConfig.consumidor_final_nombre },
                      { value: NUEVO_CLIENTE_ID, label: 'Cliente nuevo…' },
                      ...clientes.map((cliente) => ({ value: cliente.id, label: cliente.nombre, description: cliente.ruc || 'Sin identificación', keywords: cliente.ruc })),
                    ]}
                  />
                  {clienteSeleccionado === NUEVO_CLIENTE_ID && (
                    <div className="grid gap-2">
                      <Input aria-label="Cédula o RUC" inputMode="numeric" placeholder="Cédula o RUC" value={nuevo.identificacion} onChange={(e) => setNuevo({ ...nuevo, identificacion: e.target.value })} />
                      <Input aria-label="Nombre del cliente" placeholder="Nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
                      <Input aria-label="Correo del cliente" type="email" placeholder="Correo para enviar la factura" value={nuevo.email} onChange={(e) => setNuevo({ ...nuevo, email: e.target.value })} />
                    </div>
                  )}
                  {electronica && clienteSeleccionado === CONSUMIDOR_FINAL_ID && (
                    <p aria-live="polite" className={`rounded-md p-3 text-sm ${problemaCliente ? 'bg-amber-50 text-amber-900' : 'bg-muted text-muted-foreground'}`}>
                      {problemaCliente ?? 'Una factura a consumidor final no se puede anular después de emitida.'}
                    </p>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {PAYMENT_METHODS.map((method) => {
                    const Icon = method.icon;
                    const active = paymentMethod === method.value;
                    return (
                      <button
                        key={method.value}
                        type="button"
                        onClick={() => setPaymentMethod(method.value)}
                        className={`rounded-[5px] border p-3 text-left transition ${
                          active
                            ? 'border-[#1e61f0] bg-blue-50 text-[#1e61f0]'
                            : 'hover:bg-muted'
                        }`}
                      >
                        <Icon className="mb-2 h-4 w-4" />
                        <span className="text-sm font-semibold">{method.label}</span>
                      </button>
                    );
                  })}
                </div>

                <CostCenterSelect state={costCenter} />

                {paymentMethod === 'efectivo' && (
                  <div className="space-y-2">
                    <Label htmlFor="amount-received">Efectivo recibido</Label>
                    <Input
                      id="amount-received"
                      type="number"
                      min="0"
                      step="0.01"
                      value={amountReceived || ''}
                      onChange={(event) => setAmountReceived(Number.parseFloat(event.target.value) || 0)}
                    />
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Carrito</CardTitle>
                <CardDescription>{cart.length} productos en la venta actual.</CardDescription>
              </CardHeader>
              <CardContent>
                {cart.length === 0 ? (
                  <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Agrega productos desde el catálogo para iniciar la venta.
                  </div>
                ) : (
                  <ul className="divide-y rounded-md border">
                    {cart.map((item) => (
                      <li key={item.id} className="space-y-2 p-3">
                        <div className="flex items-start gap-3">
                          <ProductImageThumbnail
                            companyId={companyId}
                            pathname={item.imagePathname}
                            alt={item.nombre}
                            getToken={getProductImageToken}
                            className="h-10 w-10"
                            placeholderClassName="h-10 w-10"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-medium">{item.nombre}</p>
                            <p className="text-xs text-muted-foreground">
                              {item.codigo} | {formatCurrency(item.precioUnitario)} / {item.unidad}
                            </p>
                            <PresentationSelect
                              product={productosCatalogo.find((p) => p.id === item.productId)}
                              value={item.presentacionId}
                              quantity={item.cantidad}
                              onChange={(presentacionId) => updatePresentation(item.id, presentacionId)}
                            />
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Quitar ${item.nombre}`}
                            className="h-8 w-8 shrink-0 text-destructive"
                            onClick={() => removeFromCart(item.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-1">
                            <Button type="button" variant="outline" size="icon" aria-label={`Restar ${item.nombre}`} className="h-8 w-8" onClick={() => updateQuantity(item.id, item.cantidad - 1)}>
                              <Minus className="h-3 w-3" />
                            </Button>
                            <Input
                              type="number"
                              min="0.01"
                              step="0.01"
                              aria-label={`Cantidad de ${item.nombre}`}
                              value={item.cantidad}
                              onChange={(event) => updateQuantity(item.id, Number(event.target.value) || 0.01)}
                              className="h-8 w-20 text-center"
                            />
                            <Button type="button" variant="outline" size="icon" aria-label={`Sumar ${item.nombre}`} className="h-8 w-8" onClick={() => updateQuantity(item.id, item.cantidad + 1)}>
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                          <span className="font-medium tabular-nums">{formatCurrency(item.cantidad * item.precioUnitario)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
              <CardFooter className="flex-col gap-3 border-t">
                <div className="w-full space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span className="font-medium">{formatCurrency(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">IVA</span>
                    <span className="font-medium">{formatCurrency(iva)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-lg font-bold">
                    <span>Total</span>
                    <span className="text-primary">{formatCurrency(total)}</span>
                  </div>
                  {paymentMethod === 'efectivo' && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Vuelto</span>
                      <span className={change >= 0 ? 'font-bold text-green-600' : 'font-bold text-red-600'}>
                        {formatCurrency(Math.max(0, change))}
                      </span>
                    </div>
                  )}
                </div>
                <p role="alert" className="min-h-5 w-full text-sm text-destructive">{aviso}</p>
                <Button
                  onClick={handleFinalizarVenta}
                  className="w-full rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                  disabled={isLoadingData || isSubmitting || !emision}
                >
                  {isSubmitting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <ShoppingCart className="mr-2 h-4 w-4" />
                  )}
                  {electronica ? 'Cobrar y emitir factura' : 'Cobrar'} · {formatCurrency(total)}
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
      </main>
      {resultado && emision && companyId && (
        <PosResult
          resultado={resultado}
          empresa={{ nombre: emision.empresa, ruc: emision.ruc }}
          companyId={companyId}
          getToken={getProductImageToken}
          onClose={() => setResultado(null)}
        />
      )}
    </div>
  );
}

function cnProductCard(disabled: boolean) {
  return `rounded-[5px] border bg-white p-4 transition hover:border-[#1e61f0] hover:shadow-sm ${
    disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
  }`;
}
