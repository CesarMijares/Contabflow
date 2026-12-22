'use client';

import { CostCenterSelect, useCostCenter } from '@/components/cost-center-select';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Barcode,
  CreditCard,
  FileCheck2,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { ProductImageThumbnail } from '@/components/product-image-thumbnail';
import { PresentationSelect } from '@/components/presentation-select';
import { presentationLabel, type Presentacion } from '@/lib/presentations';

type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  telefono?: string;
  direccion?: string;
};

type ProductoCatalogo = {
  id: string;
  codigo_principal: string;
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

const PAYMENT_METHODS = [
  { value: 'efectivo', label: 'Efectivo', icon: Banknote },
  { value: 'tarjeta', label: 'Tarjeta', icon: CreditCard },
  { value: 'transferencia', label: 'Transferencia', icon: Banknote },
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
  const [busqueda, setBusqueda] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const costCenter = useCostCenter('sales');
  const [paymentMethod, setPaymentMethod] =
    useState<(typeof PAYMENT_METHODS)[number]['value']>('efectivo');
  const [amountReceived, setAmountReceived] = useState(0);

  const getProductImageToken = useCallback(async () => {
    if (!user) throw new Error('No hay usuario autenticado');
    return user.getIdToken();
  }, [user]);

  const numeroVenta = useMemo(
    () => `${posConfig.prefijo}-${String(posConfig.secuencial_actual + 1).padStart(9, '0')}`,
    [posConfig.prefijo, posConfig.secuencial_actual]
  );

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
          normalize(producto.categoria_nombre ?? '').includes(term)
        );
      })
      .slice(0, 30);
  }, [busqueda, productosCatalogo]);

  const addToCart = (producto: ProductoCatalogo) => {
    if (posConfig.descontar_inventario && !producto.es_servicio && producto.cantidad <= 0) {
      toast({
        variant: 'destructive',
        title: 'Sin stock',
        description: `${producto.nombre} no tiene cantidad disponible.`,
      });
      return;
    }

    setCart((current) => {
      const existing = current.find((item) => item.productId === producto.id && !item.presentacionId);
      if (existing) {
        return current.map((item) =>
          item.id === existing.id
            ? {
                ...item,
                cantidad: Math.min(item.cantidad + 1, posConfig.descontar_inventario ? item.stock : item.cantidad + 1),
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
          nombre: producto.nombre,
          unidad: producto.unidad_medida || 'unidad',
          presentacionId: '',
          factor: 1,
          stock: producto.es_servicio ? Number.MAX_SAFE_INTEGER : producto.cantidad,
          imagePathname: producto.image_pathname ?? null,
          cantidad: 1,
          precioUnitario: producto.precio_unitario,
          ivaPorcentaje: getProductVatRate(producto, posConfig.iva_porcentaje),
        },
      ];
    });
  };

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

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.cantidad * item.precioUnitario, 0),
    [cart]
  );

  const iva = useMemo(
    () =>
      cart.reduce(
        (sum, item) => sum + item.cantidad * item.precioUnitario * (item.ivaPorcentaje / 100),
        0
      ),
    [cart]
  );

  const total = subtotal + iva;
  const change = amountReceived - total;
  const isCashPaymentInvalid = paymentMethod === 'efectivo' && amountReceived < total;

  const resetSale = () => {
    setCart([]);
    setAmountReceived(0);
    setPaymentMethod('efectivo');
    setClienteSeleccionado(CONSUMIDOR_FINAL_ID);
    setBusqueda('');
  };

  const handleFinalizarVenta = async () => {
    if (!companyId || !user || !selectedClient) return;

    if (cart.length === 0 || total <= 0) {
      toast({
        variant: 'destructive',
        title: 'Venta vacia',
        description: 'Agrega al menos un producto al carrito.',
      });
      return;
    }

    if (isCashPaymentInvalid) {
      toast({
        variant: 'destructive',
        title: 'Monto insuficiente',
        description: 'El efectivo recibido no puede ser menor al total.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/facturacion-fisica/create', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId,
          cliente: selectedClient,
          paymentMethod,
          ...costCenter.payload,
          amountReceived: paymentMethod === 'efectivo' ? amountReceived : total,
          items: cart,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo registrar la venta POS.');

      toast({
        title: 'Venta registrada',
        description: `Se registro la venta ${result.numero || numeroVenta} y el asiento ${result.entryId}.`,
      });

      setPosConfig((current) => ({
        ...current,
        secuencial_actual: current.secuencial_actual + 1,
      }));
      await loadData();
      resetSale();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al registrar venta',
        description: error.message || 'No se pudo registrar la venta POS.',
      });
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
              POS - Venta de productos
            </h1>
            <p className="text-sm text-muted-foreground">
              Punto de venta conectado con inventario, clientes, facturacion fisica y libro diario.
            </p>
          </div>
        </div>
        <Button
          onClick={handleFinalizarVenta}
          className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
          disabled={isLoadingData || isSubmitting || cart.length === 0 || isCashPaymentInvalid}
        >
          {isSubmitting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <FileCheck2 className="mr-2 h-4 w-4" />
          )}
          Cobrar venta
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="grid gap-6 xl:grid-cols-[1fr_460px]">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div>
                    <CardTitle>Catalogo de productos</CardTitle>
                    <CardDescription>
                      Busca por codigo, nombre o categoria y agrega productos al carrito.
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="w-fit">
                    <Barcode className="mr-2 h-4 w-4" />
                    {numeroVenta}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="relative mb-4">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={busqueda}
                    onChange={(event) => setBusqueda(event.target.value)}
                    placeholder="Buscar producto por codigo, nombre o categoria..."
                    className="pl-9"
                  />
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
                          onClick={() => addToCart(producto)}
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
                              {producto.categoria_nombre || 'Sin categoria'}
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
                  <Label>Cliente</Label>
                  <Select value={clienteSeleccionado} onValueChange={setClienteSeleccionado}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar cliente" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={CONSUMIDOR_FINAL_ID}>{posConfig.consumidor_final_nombre}</SelectItem>
                      {clientes.map((cliente) => (
                        <SelectItem key={cliente.id} value={cliente.id}>
                          {cliente.nombre} ({cliente.ruc || 'Sin identificacion'})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                    Agrega productos desde el catalogo para iniciar la venta.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Producto</TableHead>
                          <TableHead className="w-[120px]">Cantidad</TableHead>
                          <TableHead className="text-right">Total</TableHead>
                          <TableHead className="w-[44px]" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {cart.map((item) => (
                          <TableRow key={item.id}>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <ProductImageThumbnail
                                  companyId={companyId}
                                  pathname={item.imagePathname}
                                  alt={item.nombre}
                                  getToken={getProductImageToken}
                                  className="h-10 w-10"
                                  placeholderClassName="h-10 w-10"
                                />
                                <div className="min-w-0">
                                  <p className="truncate font-medium">{item.nombre}</p>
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
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => updateQuantity(item.id, item.cantidad - 1)}
                                >
                                  <Minus className="h-3 w-3" />
                                </Button>
                                <Input
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  value={item.cantidad}
                                  onChange={(event) => updateQuantity(item.id, Number(event.target.value) || 0.01)}
                                  className="h-7 w-16 text-center"
                                />
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() => updateQuantity(item.id, item.cantidad + 1)}
                                >
                                  <Plus className="h-3 w-3" />
                                </Button>
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {formatCurrency(item.cantidad * item.precioUnitario)}
                            </TableCell>
                            <TableCell>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive"
                                onClick={() => removeFromCart(item.id)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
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
                      <span className="text-muted-foreground">Cambio</span>
                      <span className={change >= 0 ? 'font-bold text-green-600' : 'font-bold text-red-600'}>
                        {formatCurrency(Math.max(0, change))}
                      </span>
                    </div>
                  )}
                </div>
                <Button
                  onClick={handleFinalizarVenta}
                  className="w-full rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                  disabled={isLoadingData || isSubmitting || cart.length === 0 || isCashPaymentInvalid}
                >
                  {isSubmitting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <ShoppingCart className="mr-2 h-4 w-4" />
                  )}
                  Cobrar {formatCurrency(total)}
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}

function cnProductCard(disabled: boolean) {
  return `rounded-[5px] border bg-white p-4 transition hover:border-[#1e61f0] hover:shadow-sm ${
    disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
  }`;
}
