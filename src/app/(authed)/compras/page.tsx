'use client';

import { ScanStatus, type EstadoLectura } from '@/components/scan-status';
import { useBarcodeScanner } from '@/hooks/use-barcode-scanner';
import { buscarPorCodigo, interpretarLectura } from '@/lib/barcode';
import { SIN_CUENTAS, type CuentasDinero } from '@/components/money/money-account-field';
import { CATEGORIES, categoryOfAccount, isFixedAssetAccount } from '@/lib/fixed-assets';
import { useCostCenter } from '@/components/cost-center-select';
import { LoadMore } from '@/components/period-list';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileCheck2,
  Loader2,
  Lock,
  PackagePlus,
  Plus,
  Search,
  ShoppingBasket,
} from 'lucide-react';
import { endOfMonth, format, startOfMonth } from 'date-fns';
import { SidebarTrigger } from '@/components/ui/sidebar';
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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { evaluateAccess } from '@/lib/access-control';
import { InvoiceImagePreview } from './_components/invoice-image-preview';
import { PurchaseCartCard } from './_components/purchase-cart-card';
import { PurchaseDetailDialog } from './_components/purchase-detail-dialog';
import { PurchaseDocumentCard } from './_components/purchase-document-card';
import { PurchaseHistorySection } from './_components/purchase-history-section';
import { isServiceProduct } from '@/lib/sales-accounts-core';
import { presentationLabel, readPresentaciones, type Presentacion } from '@/lib/presentations';
import { lastPurchasePrices } from '@/lib/purchase-prices';

type Proveedor = {
  id: string;
  nombre: string;
  ruc?: string;
  email?: string;
  telefono?: string;
  estado?: 'Activo' | 'Inactivo';
};

const MAX_PRODUCTOS_VISIBLES = 100;

type Producto = {
  id: string;
  codigo_principal?: string;
  codigo_auxiliar?: string | null;
  codigo_barras?: string | null;
  codigo?: string;
  nombre: string;
  categoria_nombre?: string;
  unidad_medida?: string;
  presentaciones?: Presentacion[];
  cantidad?: number;
  precio_unitario?: number;
  precio_compra_unitario?: number;
  /** Promedio del Kardex: sirve de sugerencia si aún no hay compras. */
  costo_promedio?: number;
  ultimo_precio_compra?: number;
  ultima_compra_at?: string;
  ultimo_proveedor_id?: string;
  tipo?: string;
  proveedor_ids?: string[];
  proveedor_nombres?: string[];
  proveedor_rucs?: string[];
  proveedor_principal_id?: string | null;
  proveedor_principal_nombre?: string | null;
  tarifa_iva?: string;
};

type Cuenta = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type CompraHistorica = {
  id: string;
  proveedorId?: string;
  proveedorNombre?: string;
  proveedorRuc?: string;
  fecha?: string;
  numeroDocumento?: string | null;
  subtotal?: number;
  iva?: number;
  total?: number;
  estado?: string;
  documentStatus?: string | null;
  documentCorrectionType?: string | null;
  facturaImagenUrl?: string | null;
  facturaImagenPathname?: string | null;
  facturaImagenNombre?: string | null;
  accountingStatus?: string | null;
  journalEntryId?: string | null;
  formaPago?: string | null;
  paymentDetails?: { cuentaId?: string; bankName?: string; reference?: string } | null;
  items?: Array<{
    productoId?: string;
    codigo?: string;
    nombre?: string;
    unidad?: string;
    cantidad?: number;
    precioCompra?: number;
    precioVenta?: number;
    ivaPorcentaje?: number;
    subtotal?: number;
  }>;
};

type CompraLinea = {
  presentacionId?: string;
  unidadBase?: string;
  presentaciones?: Presentacion[];
  id: string;
  productId?: string;
  codigo: string;
  nombre: string;
  unidad: string;
  stockActual: number;
  cantidad: number;
  precioCompra: number;
  precioVenta: number;
  ivaPorcentaje: number;
  ultimoPrecioCompra: number;
  ultimaCompra: string | null;
  isNewProduct?: boolean;
};

type OcrSuggestion = {
  extracted: {
    supplierName?: string;
    supplierRuc?: string;
    documentNumber?: string;
    issueDate?: string;
    subtotal?: number;
    subtotal0?: number;
    subtotalIva?: number;
    iva?: number;
    total?: number;
    confidence?: number;
  };
  providerMatch?: {
    id: string;
    nombre: string;
    ruc?: string;
    confidence?: number;
  } | null;
  items: Array<{
    description: string;
    code?: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    ivaRate: number;
    productMatch?: {
      id: string;
      nombre: string;
      unidad: string;
      precioVenta: number;
      tarifaIva?: string;
      confidence?: number;
    } | null;
  }>;
  accountingPreview?: {
    subtotal: number;
    iva: number;
    total: number;
    form104: {
      compras15: number;
      compras0: number;
      ivaCompras: number;
    };
  };
  warnings?: string[];
};

type PaymentMethod = 'credito' | 'efectivo' | 'transferencia';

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

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeDocumentNumber = (value: string) => value.trim().slice(0, 18);
const isSupportedInvoiceDocument = (file: File) =>
  file.type.startsWith('image/') || file.type === 'application/pdf';
const isImageDocument = (file: File) => file.type.startsWith('image/');

const getCurrentMonthRange = () => {
  const now = new Date();
  return {
    from: format(startOfMonth(now), 'yyyy-MM-dd'),
    to: format(endOfMonth(now), 'yyyy-MM-dd'),
  };
};

const getVatRate = (producto: Producto) => {
  const rawRate = String(producto.tarifa_iva ?? '').toUpperCase();
  if (rawRate === '0' || rawRate === 'NOO' || rawRate === 'EXE') return 0;
  const parsed = Number(rawRate);
  return Number.isFinite(parsed) ? parsed : 15;
};

export default function ComprasPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  // Ítem 65: compra de mercadería (inventario) o de gasto (cuenta de gasto con centro de costo).
  const [tipoCompra, setTipoCompra] = useState<'mercaderia' | 'gasto' | 'activo'>('mercaderia');
  // Compra de activo fijo (H-23): cuenta, alta en Activos fijos y vida útil.
  const [assetAccountId, setAssetAccountId] = useState('');
  const [registrarActivo, setRegistrarActivo] = useState(true);
  const [vidaAnios, setVidaAnios] = useState('');
  const [expenseAccountId, setExpenseAccountId] = useState('');
  const costCenter = useCostCenter('purchases');
  const [comprasHistoricas, setComprasHistoricas] = useState<CompraHistorica[]>([]);
  const [proveedorId, setProveedorId] = useState('');
  const [lectura, setLectura] = useState<EstadoLectura>(null);
  const [busqueda, setBusqueda] = useState('');
  const [fechaCompra, setFechaCompra] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [numeroDocumento, setNumeroDocumento] = useState('');
  const [formaPago, setFormaPago] = useState<PaymentMethod>('efectivo');
  const [cuentasDinero, setCuentasDinero] = useState<CuentasDinero>(SIN_CUENTAS);
  const [cuentaPago, setCuentaPago] = useState('');
  const [referenciaPago, setReferenciaPago] = useState('');
  const [lineas, setLineas] = useState<CompraLinea[]>([]);
  const [facturaImageFile, setFacturaImageFile] = useState<File | null>(null);
  const [facturaImagePreview, setFacturaImagePreview] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrSuggestion, setOcrSuggestion] = useState<OcrSuggestion | null>(null);
  const [busquedaFactura, setBusquedaFactura] = useState('');
  const [historialProveedorId, setHistorialProveedorId] = useState('todos');
  const [historialEstado, setHistorialEstado] = useState('todos');
  const [historialFechaDesde, setHistorialFechaDesde] = useState(() => getCurrentMonthRange().from);
  const [historialFechaHasta, setHistorialFechaHasta] = useState(() => getCurrentMonthRange().to);
  // Ítem 48: las fechas del historial las filtra el servidor, en páginas de 50.
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const rangoHistorial = useMemo(
    () => `from=${encodeURIComponent(historialFechaDesde)}&to=${encodeURIComponent(historialFechaHasta)}`,
    [historialFechaDesde, historialFechaHasta]
  );
  const [historialMontoMin, setHistorialMontoMin] = useState('');
  const [historialMontoMax, setHistorialMontoMax] = useState('');
  const [compraDetalle, setCompraDetalle] = useState<CompraHistorica | null>(null);
  const [imageViewerCompra, setImageViewerCompra] = useState<CompraHistorica | null>(null);
  const [updatingInvoiceImage, setUpdatingInvoiceImage] = useState(false);

  const getUserToken = useCallback(async () => {
    if (!user) throw new Error('No hay usuario autenticado.');
    return user.getIdToken();
  }, [user]);

  const purchaseAccess = useMemo(
    () =>
      evaluateAccess('/compras', {
        role: userProfile?.role,
        plan: userProfile?.plan,
        subscriptionStatus: userProfile?.subscriptionStatus,
        companyStatus: userProfile?.status,
        planExpiresAt: userProfile?.planExpiresAt,
      }),
    [userProfile?.plan, userProfile?.planExpiresAt, userProfile?.role, userProfile?.status, userProfile?.subscriptionStatus]
  );

  const canWritePurchases = purchaseAccess.allowed;

  const proveedorSeleccionado = useMemo(
    () => proveedores.find((proveedor) => proveedor.id === proveedorId) ?? null,
    [proveedorId, proveedores]
  );

  const cargar = useCallback(async () => {
    if (!companyId || !user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/compras/list?companyId=${encodeURIComponent(companyId)}&${rangoHistorial}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar compras.');
      }

      setNextCursor(result.nextCursor ?? null);
      setProveedores(result.proveedores ?? []);
      setProductos((result.productos ?? []) as Producto[]);
      setCuentas(result.cuentas ?? []);
      setCuentasDinero(result.cuentasDinero ?? SIN_CUENTAS);
      setComprasHistoricas(result.compras ?? []);
    } catch (error) {
      console.error('Error cargando compras:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo cargar proveedores, productos o cuentas contables.',
      });
    } finally {
      setLoading(false);
    }
    // Solo al entrar o cambiar de empresa; el cambio de fechas recarga solo la lista (abajo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, toast, user]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const pedirLista = useCallback(
    async (cursor: string | null) => {
      if (!companyId || !user) return;
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/compras/list?companyId=${encodeURIComponent(companyId)}&${rangoHistorial}&solo=lista${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar compras.');
      return result as { compras: CompraHistorica[]; nextCursor: string | null };
    },
    [companyId, user, rangoHistorial]
  );

  // Cambio de fechas del historial: vuelve a pedir la primera página de ese rango.
  const [rangoCargado, setRangoCargado] = useState(rangoHistorial);
  useEffect(() => {
    if (rangoHistorial === rangoCargado) return;
    setRangoCargado(rangoHistorial);
    void pedirLista(null)
      .then((result) => {
        if (!result) return;
        setComprasHistoricas(result.compras ?? []);
        setNextCursor(result.nextCursor ?? null);
      })
      .catch((error: any) => toast({ variant: 'destructive', title: 'Compras', description: error?.message }));
  }, [rangoHistorial, rangoCargado, pedirLista, toast]);

  const cargarMas = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const result = await pedirLista(nextCursor);
      if (!result) return;
      setComprasHistoricas((current) => [...current, ...(result.compras ?? [])]);
      setNextCursor(result.nextCursor ?? null);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Compras', description: error?.message });
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    return () => {
      if (facturaImagePreview) URL.revokeObjectURL(facturaImagePreview);
    };
  }, [facturaImagePreview]);

  const applyOcrSuggestion = useCallback(
    (suggestion: OcrSuggestion) => {
      if (suggestion.providerMatch?.id) {
        setProveedorId(suggestion.providerMatch.id);
      }

      if (suggestion.extracted?.documentNumber) {
        setNumeroDocumento(normalizeDocumentNumber(suggestion.extracted.documentNumber));
      }

      if (suggestion.extracted?.issueDate) {
        setFechaCompra(suggestion.extracted.issueDate);
      }

      const ocrLines = suggestion.items
        .filter((item) => item.quantity > 0 && item.unitPrice >= 0 && item.description?.trim())
        .map((item) => {
          const product = item.productMatch?.id
            ? productos.find((candidate) => candidate.id === item.productMatch?.id)
            : null;
          const isNewProduct = !item.productMatch?.id;
          return {
            id: crypto.randomUUID(),
            productId: item.productMatch?.id ?? undefined,
            codigo: product?.codigo_principal ?? product?.codigo ?? item.code ?? '',
            nombre: product?.nombre ?? item.productMatch?.nombre ?? item.description,
            unidad: product?.unidad_medida ?? item.productMatch?.unidad ?? 'unidad',
            unidadBase: product?.unidad_medida ?? 'unidad',
            presentacionId: '',
            presentaciones: readPresentaciones(product),
            stockActual: numberValue(product?.cantidad),
            cantidad: item.quantity,
            precioCompra: item.unitPrice,
            precioVenta:
              numberValue(product?.precio_unitario) ||
              numberValue(item.productMatch?.precioVenta) ||
              item.unitPrice,
            ivaPorcentaje: item.ivaRate,
            ultimoPrecioCompra: numberValue(product?.ultimo_precio_compra) || numberValue(product?.precio_compra_unitario),
            ultimaCompra: product?.ultima_compra_at ?? null,
            isNewProduct,
          } satisfies CompraLinea;
        });

      if (ocrLines.length > 0) {
        setLineas(ocrLines);
      }
    },
    [productos]
  );

  const analyzeInvoiceImage = useCallback(
    async (file: File) => {
      if (!companyId || !user) return;

      setOcrLoading(true);
      setOcrSuggestion(null);
      try {
        const token = await user.getIdToken();
        const formData = new FormData();
        formData.append('companyId', companyId);
        formData.append('file', file);

        const response = await fetch('/api/compras/ocr', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || 'No se pudo analizar la factura.');
        }

        const suggestion = result as OcrSuggestion;
        setOcrSuggestion(suggestion);
        applyOcrSuggestion(suggestion);

        const matchedCount = suggestion.items.filter((item) => item.productMatch).length;
        const newCount = suggestion.items.filter((item) => !item.productMatch).length;
        toast({
          title: 'Factura analizada con OCR',
          description: `Se aplicaron ${matchedCount} producto(s) vinculados y ${newCount} producto(s) nuevo(s). Revisa antes de guardar.`,
        });
      } catch (error: any) {
        setOcrSuggestion(null);
        toast({
          variant: 'destructive',
          title: 'OCR no disponible',
          description: error.message || 'No se pudo leer la factura. Puedes registrar la compra manualmente.',
        });
      } finally {
        setOcrLoading(false);
      }
    },
    [applyOcrSuggestion, companyId, toast, user]
  );

  const handleFacturaImageChange = (file: File | null) => {
    if (facturaImagePreview) URL.revokeObjectURL(facturaImagePreview);

    if (!file) {
      setFacturaImageFile(null);
      setFacturaImagePreview(null);
      setOcrSuggestion(null);
      setOcrLoading(false);
      return;
    }

    if (!isSupportedInvoiceDocument(file)) {
      toast({
        variant: 'destructive',
        title: 'Archivo no valido',
        description: 'Adjunta una imagen JPG, PNG, WebP o PDF de la factura.',
      });
      setFacturaImageFile(null);
      setFacturaImagePreview(null);
      setOcrSuggestion(null);
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: 'Documento demasiado pesado',
        description: 'El documento de la factura no debe superar 10 MB.',
      });
      setFacturaImageFile(null);
      setFacturaImagePreview(null);
      setOcrSuggestion(null);
      return;
    }

    setFacturaImageFile(file);
    setFacturaImagePreview(isImageDocument(file) ? URL.createObjectURL(file) : null);
    if (isImageDocument(file)) {
      void analyzeInvoiceImage(file);
    } else {
      setOcrSuggestion(null);
      toast({
        title: 'PDF adjunto',
        description: 'El PDF quedara vinculado a la compra. El OCR automatico se ejecuta por ahora solo sobre imagenes.',
      });
    }
  };

  // H-14: se puede comprar cualquier producto del catálogo. Primero los ya vinculados al proveedor; el
  // vínculo de los demás se crea al guardar la compra. Los servicios van como compra de gasto.
  const productosComprables = useMemo(() => {
    const term = normalize(busqueda.trim());
    const vinculado = (producto: Producto) => (producto.proveedor_ids ?? []).includes(proveedorId);
    return productos
      .filter(
        (producto) =>
          !isServiceProduct(producto) &&
          (!term ||
            normalize(producto.nombre ?? '').includes(term) ||
            normalize(producto.codigo_principal ?? producto.codigo ?? '').includes(term) ||
            normalize(producto.codigo_barras ?? '').includes(term) ||
            normalize(producto.categoria_nombre ?? '').includes(term))
      )
      .sort(
        (a, b) =>
          Number(vinculado(b)) - Number(vinculado(a)) ||
          (a.categoria_nombre ?? '').localeCompare(b.categoria_nombre ?? '') ||
          a.nombre.localeCompare(b.nombre)
      );
  }, [busqueda, productos, proveedorId]);
  const totalVinculados = productosComprables.filter((p) => (p.proveedor_ids ?? []).includes(proveedorId)).length;
  const productosVisibles = productosComprables.slice(0, Math.max(MAX_PRODUCTOS_VISIBLES, totalVinculados));

  const comprasFiltradas = useMemo(() => {
    const term = normalize(busquedaFactura.trim());
    const montoMin = historialMontoMin === '' ? null : numberValue(historialMontoMin);
    const montoMax = historialMontoMax === '' ? null : numberValue(historialMontoMax);
    const currentMonth = getCurrentMonthRange();
    const isDefaultDateRange =
      historialFechaDesde === currentMonth.from && historialFechaHasta === currentMonth.to;
    const shouldApplyDateRange = !term || !isDefaultDateRange;

    return comprasHistoricas.filter((compra) => {
      const itemsText = (compra.items ?? [])
        .map((item) => `${item.codigo ?? ''} ${item.nombre ?? ''}`)
        .join(' ');
      const fecha = compra.fecha ?? '';
      const estado = normalize(compra.estado ?? '');
      const totalCompra = numberValue(compra.total);

      if (historialProveedorId !== 'todos' && compra.proveedorId !== historialProveedorId) {
        return false;
      }
      if (historialEstado !== 'todos' && !estado.includes(normalize(historialEstado))) {
        return false;
      }
      if (shouldApplyDateRange && historialFechaDesde && fecha < historialFechaDesde) return false;
      if (shouldApplyDateRange && historialFechaHasta && fecha > historialFechaHasta) return false;
      if (montoMin !== null && totalCompra < montoMin) return false;
      if (montoMax !== null && totalCompra > montoMax) return false;
      if (!term) return true;

      return (
        normalize(compra.numeroDocumento ?? '').includes(term) ||
        normalize(compra.proveedorNombre ?? '').includes(term) ||
        normalize(compra.proveedorRuc ?? '').includes(term) ||
        normalize(itemsText).includes(term)
      );
    });
  }, [
    busquedaFactura,
    comprasHistoricas,
    historialEstado,
    historialFechaDesde,
    historialFechaHasta,
    historialMontoMax,
    historialMontoMin,
    historialProveedorId,
  ]);

  // Sin las compras anuladas y en la unidad base (H-19).
  const productoStats = useMemo(() => lastPurchasePrices(comprasHistoricas, proveedorId), [comprasHistoricas, proveedorId]);

  const addConcept = (nombre: string) => {
    setLineas((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        productId: undefined,
        codigo: '',
        nombre,
        unidad: 'servicio',
        stockActual: 0,
        cantidad: 1,
        precioCompra: 0,
        precioVenta: 0,
        ivaPorcentaje: 15,
        ultimoPrecioCompra: 0,
        ultimaCompra: null,
      },
    ]);
  };

  const cambiarTipoCompra = (tipo: 'mercaderia' | 'gasto' | 'activo') => {
    if (tipo === tipoCompra) return;
    setTipoCompra(tipo);
    setLineas([]);
  };

  const addLine = (producto: Producto, forma: Presentacion | null = null) => {
    if (tipoCompra !== 'mercaderia') {
      toast({ variant: 'warning', title: 'Esta compra no es de mercadería', description: 'En una compra de gasto o de activo fijo agrega conceptos, no productos del inventario.' });
      return;
    }
    if (!proveedorSeleccionado) {
      toast({
        variant: 'destructive',
        title: 'Selecciona proveedor',
        description: 'Primero selecciona el proveedor al que estas comprando.',
      });
      return;
    }

    setLineas((current) => {
      const existing = current.find((linea) => linea.productId === producto.id && (linea.presentacionId || '') === (forma?.id ?? ''));
      if (existing) {
        return current.map((linea) =>
          linea.id === existing.id
            ? { ...linea, cantidad: linea.cantidad + 1 }
            : linea
        );
      }

      const stats = productoStats.get(producto.id);
      const lastPurchasePrice =
        stats?.precio ||
        numberValue(producto.ultimo_precio_compra) ||
        numberValue(producto.precio_compra_unitario) ||
        numberValue(producto.costo_promedio);

      return [
        ...current,
        {
          id: crypto.randomUUID(),
          productId: producto.id,
          codigo: producto.codigo_principal ?? producto.codigo ?? producto.id,
          nombre: producto.nombre,
          unidad: forma?.nombre ?? producto.unidad_medida ?? 'unidad',
          unidadBase: producto.unidad_medida ?? 'unidad',
          presentacionId: forma?.id ?? '',
          presentaciones: readPresentaciones(producto),
          stockActual: numberValue(producto.cantidad),
          cantidad: 1,
          precioCompra: Math.round(lastPurchasePrice * (forma?.factor ?? 1) * 10000) / 10000,
          precioVenta: forma ? forma.precio : numberValue(producto.precio_unitario),
          ivaPorcentaje: getVatRate(producto),
          ultimoPrecioCompra: lastPurchasePrice,
          ultimaCompra: stats?.fecha ?? producto.ultima_compra_at ?? null,
        },
      ];
    });
  };

  // Lector de código de barras (O-28).
  const leerCodigo = (raw: string) => {
    const lectura = interpretarLectura(raw);
    if (lectura.tipo === 'error') return setLectura({ tono: 'error', texto: lectura.mensaje });
    if (lectura.tipo === 'factura') {
      return setLectura({ tono: 'aviso', texto: 'Es la clave de una factura electrónica: puedes traerla completa del SRI.', enlace: { href: `/comprobantes-recibidos?clave=${lectura.clave}`, texto: 'Abrirla en Comprobantes recibidos' } });
    }
    if (tipoCompra !== 'mercaderia') return setLectura({ tono: 'aviso', texto: 'Esta compra no es de mercadería: agrega conceptos, no productos.' });
    if (!proveedorSeleccionado) return setLectura({ tono: 'aviso', texto: 'Primero elige el proveedor y vuelve a pasar el lector.' });
    const hallado = buscarPorCodigo(productos.filter((p) => !isServiceProduct(p)), lectura.codigo);
    if (hallado === 'varios') return setLectura({ tono: 'error', texto: `Más de un producto usa el código ${lectura.codigo}. Elígelo en la lista.` });
    if (!hallado) return setLectura({ tono: 'aviso', texto: `Ningún producto tiene el código ${lectura.codigo}.`, enlace: { href: '/inventario', texto: 'Agregarlo en Inventario' } });
    addLine(hallado.producto, hallado.presentacion);
    setLectura({ tono: 'ok', texto: `Agregado: ${presentationLabel(hallado.producto.nombre, hallado.presentacion?.nombre)}. Revisa el costo.` });
  };
  useBarcodeScanner(leerCodigo, !loading);

  const updateLine = (id: string, field: keyof CompraLinea, value: number | string) => {
    if (field === 'presentacionId') {
      // Al cambiar de presentación se convierte el costo y se toma su precio de venta (H-05).
      setLineas((current) =>
        current.map((linea) => {
          if (linea.id !== id) return linea;
          const formas = linea.presentaciones ?? [];
          const antes = formas.find((p) => p.id === linea.presentacionId)?.factor ?? 1;
          const forma = formas.find((p) => p.id === value);
          const producto = productos.find((p) => p.id === linea.productId);
          return {
            ...linea,
            presentacionId: forma?.id ?? '',
            unidad: forma?.nombre ?? linea.unidadBase ?? 'unidad',
            precioCompra: Math.round((linea.precioCompra / antes) * (forma?.factor ?? 1) * 10000) / 10000,
            precioVenta: forma ? forma.precio : numberValue(producto?.precio_unitario),
          };
        })
      );
      return;
    }
    setLineas((current) =>
      current.map((linea) =>
        linea.id === id
          ? {
              ...linea,
              [field]: typeof value === 'number' ? Math.max(0, value) : value,
            }
          : linea
      )
    );
  };

  const removeLine = (id: string) => {
    setLineas((current) => current.filter((linea) => linea.id !== id));
  };

  const subtotal = useMemo(
    () => lineas.reduce((sum, linea) => sum + linea.cantidad * linea.precioCompra, 0),
    [lineas]
  );

  const iva = useMemo(
    () =>
      lineas.reduce(
        (sum, linea) => sum + linea.cantidad * linea.precioCompra * (linea.ivaPorcentaje / 100),
        0
      ),
    [lineas]
  );

  const total = subtotal + iva;

  const guardarCompra = async () => {
    if (!companyId || !user || !proveedorSeleccionado) return;

    if (!canWritePurchases) {
      toast({
        variant: 'destructive',
        title: 'Acceso restringido',
        description: purchaseAccess.reason || 'Tu rol o plan actual no permite registrar compras.',
      });
      return;
    }

    const validLines = lineas.filter(
      (linea) => linea.cantidad > 0 && linea.precioCompra >= 0 && linea.precioVenta >= 0
    );

    if (validLines.length === 0 || total <= 0) {
      toast({
        variant: 'destructive',
        title: 'Compra incompleta',
        description: 'Agrega al menos un producto con cantidad y precio de compra.',
      });
      return;
    }

    if (formaPago === 'transferencia' && !referenciaPago.trim()) {
      toast({
        variant: 'destructive',
        title: 'Datos bancarios incompletos',
        description: 'Escribe el número de referencia de la transferencia.',
      });
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      let facturaImageData = {
        url: null as string | null,
        pathname: null as string | null,
        nombre: null as string | null,
        contentType: null as string | null,
      };

      if (facturaImageFile) {
        const uploadForm = new FormData();
        uploadForm.append('file', facturaImageFile);
        uploadForm.append('companyId', companyId);
        uploadForm.append('scope', 'purchase-invoice');

        const uploadResponse = await fetch('/api/blob/upload', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: uploadForm,
        });

        const uploadResult = await uploadResponse.json().catch(() => null);
        if (!uploadResponse.ok) {
          throw new Error(uploadResult?.error || 'No se pudo subir el documento de la factura.');
        }

        facturaImageData = {
          url: String(uploadResult.downloadPath || ''),
          pathname: String(uploadResult.pathname || ''),
          nombre: facturaImageFile.name,
          contentType: String(uploadResult.contentType || facturaImageFile.type || ''),
        };
      }

      const response = await fetch('/api/compras/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          proveedor: {
            id: proveedorSeleccionado.id,
            nombre: proveedorSeleccionado.nombre,
            ruc: proveedorSeleccionado.ruc ?? '',
          },
          fecha: fechaCompra,
          numeroDocumento,
          formaPago,
          paymentDetails: {
            cuentaId: cuentaPago,
            reference: formaPago === 'transferencia' ? referenciaPago.trim() : '',
          },
          facturaImagen: facturaImageData,
          tipoCompra,
          ...(tipoCompra === 'gasto' ? { expenseAccountId, ...costCenter.payload } : {}),
          ...(tipoCompra === 'activo'
            ? { assetAccountId, activo: { registrar: registrarActivo, vidaUtilMeses: Math.round(Number(vidaAnios) * 12) } }
            : {}),
          items: validLines.map((linea) => ({
            productId: linea.productId,
            presentacionId: linea.presentacionId || '',
            codigo: linea.codigo,
            nombre: linea.nombre,
            unidad: linea.unidad,
            cantidad: linea.cantidad,
            precioCompra: linea.precioCompra,
            precioVenta: linea.precioVenta,
            ivaPorcentaje: linea.ivaPorcentaje,
            isNewProduct: linea.isNewProduct === true || !linea.productId,
          })),
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo registrar la compra.');
      }

      toast({
        title: 'Compra registrada',
        description:
          tipoCompra === 'gasto'
            ? `Gasto registrado. Asiento ${result.entryId}.`
            : tipoCompra === 'activo'
              ? `Activo registrado${result.activosCreados ? ' y agregado a Activos fijos' : ''}. Asiento ${result.entryId}.`
            : `Se actualizo inventario, precios e historial. Asiento ${result.entryId}.`,
      });

      setLineas([]);
      costCenter.reset();
      setNumeroDocumento('');
      setFormaPago('efectivo');
      setCuentaPago('');
      setReferenciaPago('');
      handleFacturaImageChange(null);
      await cargar();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al guardar compra',
        description: error.message || 'No se pudo registrar la compra.',
      });
    } finally {
      setSaving(false);
    }
  };

  const updateCompraImageState = (
    compraId: string,
    imageData: Pick<
      CompraHistorica,
      'facturaImagenUrl' | 'facturaImagenPathname' | 'facturaImagenNombre'
    >
  ) => {
    const updater = (compra: CompraHistorica) =>
      compra.id === compraId ? { ...compra, ...imageData } : compra;

    setComprasHistoricas((current) => current.map(updater));
    setCompraDetalle((current) => (current?.id === compraId ? updater(current) : current));
    setImageViewerCompra((current) => (current?.id === compraId ? updater(current) : current));
  };

  const replaceCompraImage = async (compra: CompraHistorica, file: File | null) => {
    if (!file || !companyId || !user || !canWritePurchases) return;

    if (!isSupportedInvoiceDocument(file)) {
      toast({
        variant: 'destructive',
        title: 'Archivo no valido',
        description: 'Adjunta una imagen JPG, PNG, WebP o PDF de la factura.',
      });
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: 'Documento demasiado pesado',
        description: 'El documento de la factura no debe superar 10 MB.',
      });
      return;
    }

    setUpdatingInvoiceImage(true);
    try {
      const token = await user.getIdToken();
      const uploadForm = new FormData();
      uploadForm.append('file', file);
      uploadForm.append('companyId', companyId);
      uploadForm.append('scope', 'purchase-invoice');

      const uploadResponse = await fetch('/api/blob/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: uploadForm,
      });

      const uploadResult = await uploadResponse.json().catch(() => null);
      if (!uploadResponse.ok) {
        throw new Error(uploadResult?.error || 'No se pudo subir el documento de la factura.');
      }

      const response = await fetch(`/api/compras/${compra.id}/image/replace`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          image: {
            url: String(uploadResult.downloadPath || ''),
            pathname: String(uploadResult.pathname || ''),
            nombre: file.name,
            contentType: String(uploadResult.contentType || file.type || ''),
          },
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo vincular la imagen a la compra.');
      }

      updateCompraImageState(compra.id, {
        facturaImagenUrl: result.image?.facturaImagenUrl ?? String(uploadResult.downloadPath || ''),
        facturaImagenPathname: result.image?.facturaImagenPathname ?? String(uploadResult.pathname || ''),
        facturaImagenNombre: result.image?.facturaImagenNombre ?? file.name,
      });

      toast({
        title: 'Documento actualizado',
        description: 'El nuevo documento quedo vinculado a la factura.',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo reemplazar la imagen',
        description: error.message || 'Intenta nuevamente.',
      });
    } finally {
      setUpdatingInvoiceImage(false);
    }
  };

  const removeCompraImage = async (compra: CompraHistorica) => {
    if (!companyId || !user || !canWritePurchases) return;
    if (!compra.facturaImagenPathname) return;
    if (!confirm('Deseas eliminar la imagen adjunta de esta factura?')) return;

    setUpdatingInvoiceImage(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/compras/${compra.id}/image/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar la imagen.');
      }

      updateCompraImageState(compra.id, {
        facturaImagenUrl: null,
        facturaImagenPathname: null,
        facturaImagenNombre: null,
      });

      toast({
        title: 'Imagen eliminada',
        description: 'La factura quedo sin imagen adjunta.',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo eliminar la imagen',
        description: error.message || 'Intenta nuevamente.',
      });
    } finally {
      setUpdatingInvoiceImage(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Compras
            </h1>
            <p className="text-sm text-muted-foreground">
              Registra compras a proveedores y actualiza inventario, costos y precios.
            </p>
          </div>
        </div>
        <Button
          onClick={guardarCompra}
          className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
          disabled={!canWritePurchases || loading || saving || ocrLoading || !proveedorSeleccionado || lineas.length === 0}
        >
          {saving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <FileCheck2 className="mr-2 h-4 w-4" />
          )}
          Registrar compra
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        {!canWritePurchases && (
          <Alert className="mb-6 border-amber-200 bg-amber-50 text-amber-900">
            <Lock className="h-4 w-4 text-amber-700" />
            <AlertTitle>Compras bloqueado para tu rol o plan</AlertTitle>
            <AlertDescription>
              {purchaseAccess.reason || 'Actualiza el plan o solicita un rol con permisos para registrar compras.'}
            </AlertDescription>
          </Alert>
        )}
        <div className="grid gap-6 xl:grid-cols-[1fr_480px]">
          <div className="space-y-6">
            <PurchaseDocumentCard
              proveedores={proveedores}
              proveedorId={proveedorId}
              setProveedorId={setProveedorId}
              fechaCompra={fechaCompra}
              setFechaCompra={setFechaCompra}
              numeroDocumento={numeroDocumento}
              setNumeroDocumento={setNumeroDocumento}
              canWritePurchases={canWritePurchases}
              facturaImagePreview={facturaImagePreview}
              facturaImageFile={facturaImageFile}
              handleFacturaImageChange={handleFacturaImageChange}
              ocrLoading={ocrLoading}
              ocrSuggestion={ocrSuggestion}
            />

            <Card className="overflow-hidden border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <CardTitle>Productos para comprar</CardTitle>
                    <CardDescription>
                      Primero los que ya le compraste a este proveedor; después, el resto de tu catálogo.
                    </CardDescription>
                  </div>
                  {proveedorSeleccionado && (
                    <Badge variant="outline" className="w-fit">
                      {proveedorSeleccionado.nombre}
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={busqueda}
                    onChange={(event) => setBusqueda(event.target.value)}
                    placeholder="Buscar por código, nombre o categoría..."
                    className="pl-9"
                  />
                </div>
                <ScanStatus estado={lectura} ayuda="Pasa el lector por el código de barras del producto o de la factura del proveedor." />

                {loading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : !proveedorSeleccionado ? (
                  <Alert>
                    <ShoppingBasket className="h-4 w-4" />
                    <AlertTitle>Selecciona un proveedor</AlertTitle>
                    <AlertDescription>
                      Al seleccionar un proveedor podrás agregar cualquier producto de tu catálogo.
                    </AlertDescription>
                  </Alert>
                ) : productosComprables.length === 0 ? (
                  <Alert>
                    <PackagePlus className="h-4 w-4" />
                    <AlertTitle>{busqueda.trim() ? 'Sin resultados' : 'Tu catálogo está vacío'}</AlertTitle>
                    <AlertDescription>
                      {busqueda.trim() ? 'Ningún producto coincide con la búsqueda.' : 'Crea primero el producto en Inventario.'}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Producto</TableHead>
                          <TableHead>Categoría</TableHead>
                          <TableHead className="text-right">Stock</TableHead>
                          <TableHead className="text-right">Último costo</TableHead>
                          <TableHead>Última compra</TableHead>
                          <TableHead className="text-right">Venta actual</TableHead>
                          <TableHead className="w-[110px] text-right">Acción</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {productosVisibles.map((producto, index) => {
                          const stats = productoStats.get(producto.id);
                          const lastPrice =
                            stats?.precio ||
                            numberValue(producto.ultimo_precio_compra) ||
                            numberValue(producto.precio_compra_unitario) ||
        numberValue(producto.costo_promedio);
                          const lastDate = stats?.fecha || producto.ultima_compra_at || null;
                          return (
                            <Fragment key={producto.id}>
                            {(index === 0 || index === totalVinculados) && (
                              <TableRow className="bg-muted/40 hover:bg-muted/40">
                                <TableCell colSpan={7} className="py-2 text-xs font-semibold text-muted-foreground">
                                  {index < totalVinculados ? `Ya vinculados a ${proveedorSeleccionado.nombre}` : 'Otros productos de tu catálogo (se vinculan al guardar)'}
                                </TableCell>
                              </TableRow>
                            )}
                            <TableRow>
                              <TableCell>
                                <p className="font-medium">{producto.nombre}</p>
                                <p className="text-xs text-muted-foreground">
                                  {producto.codigo_principal ?? producto.codigo ?? producto.id}
                                </p>
                              </TableCell>
                              <TableCell>{producto.categoria_nombre || 'Sin categoría'}</TableCell>
                              <TableCell className="text-right">
                                {numberValue(producto.cantidad).toLocaleString('es-EC')} {producto.unidad_medida || 'u'}
                              </TableCell>
                              <TableCell className="text-right">{formatCurrency(lastPrice)}</TableCell>
                              <TableCell>{lastDate || 'Sin compras'}</TableCell>
                              <TableCell className="text-right">
                                {formatCurrency(numberValue(producto.precio_unitario))}
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="rounded-[3px]"
                                  disabled={!canWritePurchases}
                                  onClick={() => addLine(producto)}
                                >
                                  <Plus className="mr-1 h-4 w-4" />
                                  Agregar
                                </Button>
                              </TableCell>
                            </TableRow>
                            </Fragment>
                          );
                        })}
                      </TableBody>
                    </Table>
                    {productosComprables.length > productosVisibles.length && (
                      <p className="border-t p-3 text-xs text-muted-foreground">
                        Se muestran {productosVisibles.length} de {productosComprables.length}. Usa el buscador para encontrar el resto.
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <PurchaseHistorySection
              companyId={companyId}
              proveedores={proveedores}
              compras={comprasFiltradas}
              busquedaFactura={busquedaFactura}
              historialProveedorId={historialProveedorId}
              historialEstado={historialEstado}
              historialFechaDesde={historialFechaDesde}
              historialFechaHasta={historialFechaHasta}
              historialMontoMin={historialMontoMin}
              historialMontoMax={historialMontoMax}
              getToken={getUserToken}
              onBusquedaFacturaChange={setBusquedaFactura}
              onHistorialProveedorChange={setHistorialProveedorId}
              onHistorialEstadoChange={setHistorialEstado}
              onHistorialFechaDesdeChange={setHistorialFechaDesde}
              onHistorialFechaHastaChange={setHistorialFechaHasta}
              onHistorialMontoMinChange={setHistorialMontoMin}
              onHistorialMontoMaxChange={setHistorialMontoMax}
              onClearFilters={() => {
                const currentMonth = getCurrentMonthRange();
                setBusquedaFactura('');
                setHistorialProveedorId('todos');
                setHistorialEstado('todos');
                setHistorialFechaDesde(currentMonth.from);
                setHistorialFechaHasta(currentMonth.to);
                setHistorialMontoMin('');
                setHistorialMontoMax('');
              }}
              onViewDetail={setCompraDetalle}
            />
            {comprasHistoricas.length > 0 ? (
              <LoadMore
                count={comprasHistoricas.length}
                period={{ key: 'custom', from: historialFechaDesde, to: historialFechaHasta }}
                hasMore={Boolean(nextCursor)}
                loading={loadingMore}
                onClick={() => void cargarMas()}
              />
            ) : null}
          </div>

          <div className="space-y-6">
            <PurchaseCartCard
              formaPago={formaPago}
              cuentasDinero={cuentasDinero}
              cuentaPago={cuentaPago}
              referenciaPago={referenciaPago}
              lineas={lineas}
              subtotal={subtotal}
              iva={iva}
              total={total}
              canWritePurchases={canWritePurchases}
              loading={loading}
              saving={saving}
              ocrLoading={ocrLoading}
              hasProviderSelected={Boolean(proveedorSeleccionado)}
              setFormaPago={(value) => {
                setCuentaPago('');
                setFormaPago(value);
              }}
              setCuentaPago={setCuentaPago}
              setReferenciaPago={setReferenciaPago}
              removeLine={removeLine}
              updateLine={updateLine}
              guardarCompra={guardarCompra}
              gasto={{
                tipo: tipoCompra,
                setTipo: cambiarTipoCompra,
                expenseAccountId,
                setExpenseAccountId,
                expenseAccounts: cuentas
                  .filter((c) => c.type === 'EXPENSE' && c.isActive !== false && c.acceptsEntries !== false)
                  .sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true })),
                costCenter,
                addConcept,
                activo: {
                  accountId: assetAccountId,
                  setAccountId: (id) => {
                    setAssetAccountId(id);
                    const cuenta = cuentas.find((c) => c.id === id);
                    if (cuenta) setVidaAnios(String(CATEGORIES[categoryOfAccount(cuenta.name)].minYears));
                  },
                  accounts: cuentas
                    .filter(isFixedAssetAccount)
                    .sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true })),
                  registrar: registrarActivo,
                  setRegistrar: setRegistrarActivo,
                  vidaAnios,
                  setVidaAnios,
                },
              }}
            />
          </div>
        </div>
      </main>
      <PurchaseDetailDialog
        compra={compraDetalle}
        companyId={companyId}
        productos={productos}
        cuentas={cuentas}
        canWritePurchases={canWritePurchases}
        updatingInvoiceImage={updatingInvoiceImage}
        getToken={getUserToken}
        onClose={() => setCompraDetalle(null)}
        onOpenImageViewer={setImageViewerCompra}
        onReplaceImage={(compra, file) => void replaceCompraImage(compra, file)}
        onRemoveImage={(compra) => void removeCompraImage(compra)}
      />

      <Dialog open={Boolean(imageViewerCompra)} onOpenChange={(open) => !open && setImageViewerCompra(null)}>
        <DialogContent className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-6xl overflow-y-auto sm:max-h-[94vh]">
          <DialogHeader>
            <DialogTitle>Imagen de factura</DialogTitle>
            <DialogDescription>
              {imageViewerCompra?.numeroDocumento || 'Factura sin número'} - {imageViewerCompra?.proveedorNombre || 'Proveedor no registrado'}
            </DialogDescription>
          </DialogHeader>

          {imageViewerCompra && (
            <InvoiceImagePreview
              companyId={companyId}
              pathname={imageViewerCompra.facturaImagenPathname}
              alt={`Factura ${imageViewerCompra.numeroDocumento ?? imageViewerCompra.id}`}
              getToken={getUserToken}
              className="max-h-[72vh] min-h-[260px] w-full object-contain sm:min-h-[420px]"
              placeholderClassName="min-h-[260px] w-full sm:min-h-[420px]"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}





