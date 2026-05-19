'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  CalendarDays,
  FileCheck2,
  FileImage,
  FileSearch,
  FileUp,
  Loader2,
  Lock,
  PackagePlus,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
  Eye,
  ExternalLink,
  X,
} from 'lucide-react';
import { endOfMonth, format, startOfMonth } from 'date-fns';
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
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { LocalScannerButton } from '@/components/documents/local-scanner-button';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { evaluateAccess } from '@/lib/access-control';

type Proveedor = {
  id: string;
  nombre: string;
  ruc?: string;
  email?: string;
  telefono?: string;
  estado?: 'Activo' | 'Inactivo';
};

type Producto = {
  id: string;
  codigo_principal?: string;
  codigo?: string;
  nombre: string;
  categoria_nombre?: string;
  unidad_medida?: string;
  cantidad?: number;
  precio_unitario?: number;
  precio_compra_unitario?: number;
  ultimo_precio_compra?: number;
  ultima_compra_at?: string;
  ultimo_proveedor_id?: string;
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
  id: string;
  productId: string;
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

const PAYMENT_METHODS = [
  { value: 'credito', label: 'Crédito proveedor' },
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia bancaria' },
] as const;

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

const pickAccount = (
  accounts: Cuenta[],
  matcher: (account: Cuenta) => boolean,
  fallbackType?: string
) => {
  const activeAccounts = accounts.filter(
    (account) => account.isActive && account.acceptsEntries !== false
  );
  const directMatch = activeAccounts.find(matcher);
  if (directMatch) return directMatch;
  if (!fallbackType) return null;
  return activeAccounts.find((account) => account.type === fallbackType) ?? null;
};

const purchaseItemSubtotal = (item: NonNullable<CompraHistorica['items']>[number]) => {
  const directSubtotal = numberValue(item.subtotal);
  if (directSubtotal > 0) return directSubtotal;
  return numberValue(item.cantidad) * numberValue(item.precioCompra);
};

const purchaseItemIva = (item: NonNullable<CompraHistorica['items']>[number]) =>
  purchaseItemSubtotal(item) * (numberValue(item.ivaPorcentaje) / 100);

const getPurchaseTaxImpact = (compra: CompraHistorica) => {
  const items = compra.items ?? [];
  const base15 = items
    .filter((item) => numberValue(item.ivaPorcentaje) > 0)
    .reduce((sum, item) => sum + purchaseItemSubtotal(item), 0);
  const base0 = items
    .filter((item) => numberValue(item.ivaPorcentaje) <= 0)
    .reduce((sum, item) => sum + purchaseItemSubtotal(item), 0);
  const ivaCalculado = items.reduce((sum, item) => sum + purchaseItemIva(item), 0);

  return {
    base15,
    base0,
    ivaCalculado,
  };
};

const getPurchaseAccountingRows = (
  compra: CompraHistorica,
  cuentas: Cuenta[],
  formaPago: string | null | undefined
) => {
  const inventoryAccount = pickAccount(
    cuentas,
    (account) => {
      const name = normalize(account.name);
      return name.includes('inventario') || name.includes('mercaderia');
    },
    'ASSET'
  );
  const ivaAccount = pickAccount(
    cuentas,
    (account) => {
      const name = normalize(account.name);
      return name.includes('iva') && (name.includes('compra') || name.includes('credito'));
    },
    'ASSET'
  );
  const payableAccount = pickAccount(
    cuentas,
    (account) => {
      const name = normalize(account.name);
      return name.includes('cuentas por pagar') || name.includes('proveedores');
    },
    'LIABILITY'
  );
  const cashAccount = pickAccount(
    cuentas,
    (account) => {
      const name = normalize(account.name);
      return name.includes('caja') || name.includes('efectivo');
    },
    'ASSET'
  );
  const bankAccount = pickAccount(
    cuentas,
    (account) => normalize(account.name).includes('banco'),
    'ASSET'
  );
  const creditAccount =
    formaPago === 'credito' ? payableAccount : formaPago === 'efectivo' ? cashAccount : bankAccount;

  return [
    {
      account: inventoryAccount,
      label: 'Inventario / mercaderia',
      debe: numberValue(compra.subtotal),
      haber: 0,
    },
    {
      account: ivaAccount,
      label: 'IVA en compras',
      debe: numberValue(compra.iva),
      haber: 0,
    },
    {
      account: creditAccount,
      label: formaPago === 'credito' ? 'Cuentas por pagar proveedor' : formaPago === 'efectivo' ? 'Caja' : 'Bancos',
      debe: 0,
      haber: numberValue(compra.total),
    },
  ];
};

function InvoiceImagePreview({
  companyId,
  pathname,
  alt,
  getToken,
  className = 'h-14 w-14',
  placeholderClassName = 'h-14 w-14',
}: {
  companyId?: string | null;
  pathname?: string | null;
  alt: string;
  getToken: () => Promise<string>;
  className?: string;
  placeholderClassName?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;

    async function loadImage() {
      if (!companyId || !pathname) {
        setSrc(null);
        setFailed(false);
        return;
      }

      try {
        setFailed(false);
        const token = await getToken();
        const response = await fetch(
          `/api/blob/file?companyId=${encodeURIComponent(companyId)}&pathname=${encodeURIComponent(pathname)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!response.ok) throw new Error('No se pudo cargar la imagen');

        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setSrc(objectUrl);
      } catch {
        if (!cancelled) {
          setSrc(null);
          setFailed(true);
        }
      }
    }

    void loadImage();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [companyId, getToken, pathname]);

  if (!src || failed) {
    return (
      <div className={`flex shrink-0 items-center justify-center rounded-md border border-dashed bg-muted text-muted-foreground ${placeholderClassName}`}>
        <FileImage className="h-5 w-5" />
      </div>
    );
  }

  return (
    <a href={src} target="_blank" rel="noreferrer" title="Ver imagen de la factura">
      <Image
        src={src}
        alt={alt}
        width={80}
        height={80}
        unoptimized
        className={`shrink-0 rounded-md border object-cover shadow-sm ${className}`}
      />
    </a>
  );
}

export default function ComprasPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [comprasHistoricas, setComprasHistoricas] = useState<CompraHistorica[]>([]);
  const [proveedorId, setProveedorId] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [fechaCompra, setFechaCompra] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [numeroDocumento, setNumeroDocumento] = useState('');
  const [formaPago, setFormaPago] =
    useState<(typeof PAYMENT_METHODS)[number]['value']>('credito');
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
        `/api/compras/list?companyId=${encodeURIComponent(companyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar compras.');
      }

      setProveedores(result.proveedores ?? []);
      setProductos((result.productos ?? []) as Producto[]);
      setCuentas(result.cuentas ?? []);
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
  }, [companyId, toast, user]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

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

      const matchedLines = suggestion.items
        .filter((item) => item.productMatch?.id && item.quantity > 0 && item.unitPrice >= 0)
        .map((item) => {
          const product = productos.find((candidate) => candidate.id === item.productMatch?.id);
          return {
            id: crypto.randomUUID(),
            productId: item.productMatch!.id,
            codigo: product?.codigo_principal ?? product?.codigo ?? item.code ?? item.productMatch!.id,
            nombre: product?.nombre ?? item.productMatch!.nombre ?? item.description,
            unidad: product?.unidad_medida ?? item.productMatch!.unidad ?? 'unidad',
            stockActual: numberValue(product?.cantidad),
            cantidad: item.quantity,
            precioCompra: item.unitPrice,
            precioVenta: numberValue(product?.precio_unitario) || numberValue(item.productMatch!.precioVenta),
            ivaPorcentaje: item.ivaRate,
            ultimoPrecioCompra: numberValue(product?.ultimo_precio_compra) || numberValue(product?.precio_compra_unitario),
            ultimaCompra: product?.ultima_compra_at ?? null,
          } satisfies CompraLinea;
        });

      if (matchedLines.length > 0) {
        setLineas(matchedLines);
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
        toast({
          title: 'Factura analizada con OCR',
          description: `Se aplicaron datos de proveedor, documento y ${matchedCount} producto(s) vinculados. Revisa antes de guardar.`,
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

  const productosDelProveedor = useMemo(() => {
    const term = normalize(busqueda.trim());
    return productos
      .filter((producto) => {
        const perteneceProveedor =
          !proveedorId || (producto.proveedor_ids ?? []).includes(proveedorId);
        const matchSearch =
          !term ||
          normalize(producto.nombre ?? '').includes(term) ||
          normalize(producto.codigo_principal ?? producto.codigo ?? '').includes(term) ||
          normalize(producto.categoria_nombre ?? '').includes(term);

        return perteneceProveedor && matchSearch;
      })
      .sort((a, b) => (a.categoria_nombre ?? '').localeCompare(b.categoria_nombre ?? '') || a.nombre.localeCompare(b.nombre));
  }, [busqueda, productos, proveedorId]);

  const comprasFiltradas = useMemo(() => {
    const term = normalize(busquedaFactura.trim());
    const montoMin = historialMontoMin === '' ? null : numberValue(historialMontoMin);
    const montoMax = historialMontoMax === '' ? null : numberValue(historialMontoMax);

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
      if (historialFechaDesde && fecha < historialFechaDesde) return false;
      if (historialFechaHasta && fecha > historialFechaHasta) return false;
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

  const productoStats = useMemo(() => {
    const stats = new Map<string, { precio: number; fecha: string | null }>();

    for (const compra of comprasHistoricas) {
      if (proveedorId && compra.proveedorId !== proveedorId) continue;
      for (const item of compra.items ?? []) {
        if (!item.productoId) continue;
        if (stats.has(item.productoId)) continue;
        stats.set(item.productoId, {
          precio: numberValue(item.precioCompra),
          fecha: compra.fecha ?? null,
        });
      }
    }

    return stats;
  }, [comprasHistoricas, proveedorId]);

  const addLine = (producto: Producto) => {
    if (!proveedorSeleccionado) {
      toast({
        variant: 'destructive',
        title: 'Selecciona proveedor',
        description: 'Primero selecciona el proveedor al que estas comprando.',
      });
      return;
    }

    setLineas((current) => {
      const existing = current.find((linea) => linea.productId === producto.id);
      if (existing) {
        return current.map((linea) =>
          linea.productId === producto.id
            ? { ...linea, cantidad: linea.cantidad + 1 }
            : linea
        );
      }

      const stats = productoStats.get(producto.id);
      const lastPurchasePrice =
        stats?.precio ||
        numberValue(producto.ultimo_precio_compra) ||
        numberValue(producto.precio_compra_unitario);

      return [
        ...current,
        {
          id: crypto.randomUUID(),
          productId: producto.id,
          codigo: producto.codigo_principal ?? producto.codigo ?? producto.id,
          nombre: producto.nombre,
          unidad: producto.unidad_medida ?? 'unidad',
          stockActual: numberValue(producto.cantidad),
          cantidad: 1,
          precioCompra: lastPurchasePrice,
          precioVenta: numberValue(producto.precio_unitario),
          ivaPorcentaje: getVatRate(producto),
          ultimoPrecioCompra: lastPurchasePrice,
          ultimaCompra: stats?.fecha ?? producto.ultima_compra_at ?? null,
        },
      ];
    });
  };

  const updateLine = (id: string, field: keyof CompraLinea, value: number | string) => {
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
          facturaImagen: facturaImageData,
          items: validLines.map((linea) => ({
            productId: linea.productId,
            codigo: linea.codigo,
            nombre: linea.nombre,
            unidad: linea.unidad,
            cantidad: linea.cantidad,
            precioCompra: linea.precioCompra,
            precioVenta: linea.precioVenta,
            ivaPorcentaje: linea.ivaPorcentaje,
          })),
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo registrar la compra.');
      }

      toast({
        title: 'Compra registrada',
        description: `Se actualizo inventario, precios e historial. Asiento ${result.entryId}.`,
      });

      setLineas([]);
      setNumeroDocumento('');
      setFormaPago('credito');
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
            <Card className="overflow-hidden border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                <CardTitle>Proveedor y documento</CardTitle>
                <CardDescription>
                  Selecciona el proveedor para ver los productos que ofrece y su historial.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-2 xl:col-span-2">
                  <Label>Proveedor</Label>
                  <SearchableSelect
                    value={proveedorId}
                    onValueChange={setProveedorId}
                    placeholder="Seleccionar proveedor..."
                    searchPlaceholder="Buscar proveedor..."
                    emptyMessage="No se encontraron proveedores."
                    items={proveedores.map((proveedor) => ({
                      value: proveedor.id,
                      label: proveedor.nombre,
                      description: proveedor.ruc || 'Sin RUC',
                      keywords: `${proveedor.nombre} ${proveedor.ruc ?? ''} ${proveedor.email ?? ''}`,
                    }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Fecha</Label>
                  <div className="relative">
                    <CalendarDays className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="date"
                      value={fechaCompra}
                      onChange={(event) => setFechaCompra(event.target.value)}
                      className="pl-9"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Nro. factura / referencia</Label>
                  <Input
                    value={numeroDocumento}
                    onChange={(event) => setNumeroDocumento(normalizeDocumentNumber(event.target.value))}
                    placeholder="001-001-000000123"
                    maxLength={18}
                  />
                  <p className="text-xs text-muted-foreground">
                    Máximo 18 caracteres. {numeroDocumento.length}/18
                  </p>
                </div>
                <div className="space-y-2 xl:col-span-4">
                  <Label>Documento de la factura de compra</Label>
                  <div className="flex flex-col gap-3 rounded-md border border-dashed p-3 sm:flex-row sm:items-center">
                    <label className="inline-flex w-fit cursor-pointer items-center rounded-[3px] border bg-background px-3 py-2 text-sm font-medium transition-colors hover:border-[#1e61f0] hover:bg-blue-50 hover:text-[#1e61f0]">
                      <FileImage className="mr-2 h-4 w-4" />
                      Adjuntar imagen/PDF
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        className="sr-only"
                        disabled={!canWritePurchases}
                        onChange={(event) => handleFacturaImageChange(event.target.files?.[0] ?? null)}
                      />
                    </label>
                    <LocalScannerButton
                      documentType="purchase-invoice"
                      disabled={!canWritePurchases}
                      onScanned={handleFacturaImageChange}
                    />
                    {facturaImagePreview ? (
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <Image
                          src={facturaImagePreview}
                          alt="Vista previa de factura"
                          width={80}
                          height={80}
                          unoptimized
                          className="h-14 w-14 rounded-md border object-cover"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{facturaImageFile?.name}</p>
                          <p className="text-xs text-muted-foreground">Se guardará con la compra.</p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="ml-auto h-8 w-8"
                          onClick={() => handleFacturaImageChange(null)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : facturaImageFile ? (
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <FileCheck2 className="h-10 w-10 text-[#1e61f0]" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{facturaImageFile.name}</p>
                          <p className="text-xs text-muted-foreground">PDF listo para vincular con la compra.</p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="ml-auto h-8 w-8"
                          onClick={() => handleFacturaImageChange(null)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Imagen o PDF hasta 10 MB. Las imagenes ejecutan OCR automatico; el PDF queda vinculado como respaldo.
                      </p>
                    )}
                  </div>
                  {ocrLoading && (
                    <div className="flex items-center gap-2 rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Leyendo factura con OCR y preparando datos contables...
                    </div>
                  )}
                  {ocrSuggestion && (
                    <div className="rounded-md border border-blue-100 bg-blue-50/60 p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 font-medium text-blue-950">
                          <FileSearch className="h-4 w-4" />
                          Datos extraídos por OCR
                        </div>
                        <Badge variant="outline">
                          Confianza {Math.round(numberValue(ocrSuggestion.extracted?.confidence) * 100)}%
                        </Badge>
                      </div>
                      <div className="mt-3 grid gap-2 md:grid-cols-4">
                        <div>
                          <p className="text-xs text-muted-foreground">Proveedor detectado</p>
                          <p className="font-medium">
                            {ocrSuggestion.providerMatch?.nombre ||
                              ocrSuggestion.extracted?.supplierName ||
                              'Sin coincidencia'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Documento</p>
                          <p className="font-medium">{ocrSuggestion.extracted?.documentNumber || 'No leído'}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Fecha</p>
                          <p className="font-medium">{ocrSuggestion.extracted?.issueDate || 'No leída'}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Total leído</p>
                          <p className="font-medium">{formatCurrency(numberValue(ocrSuggestion.extracted?.total))}</p>
                        </div>
                      </div>
                      <div className="mt-3 grid gap-2 md:grid-cols-3">
                        <div className="rounded-md bg-white/70 p-2">
                          <p className="text-xs text-muted-foreground">Base IVA 104</p>
                          <p className="font-semibold">
                            {formatCurrency(numberValue(ocrSuggestion.accountingPreview?.form104?.compras15))}
                          </p>
                        </div>
                        <div className="rounded-md bg-white/70 p-2">
                          <p className="text-xs text-muted-foreground">Base 0% 104</p>
                          <p className="font-semibold">
                            {formatCurrency(numberValue(ocrSuggestion.accountingPreview?.form104?.compras0))}
                          </p>
                        </div>
                        <div className="rounded-md bg-white/70 p-2">
                          <p className="text-xs text-muted-foreground">IVA compras 104</p>
                          <p className="font-semibold">
                            {formatCurrency(numberValue(ocrSuggestion.accountingPreview?.form104?.ivaCompras))}
                          </p>
                        </div>
                      </div>
                      {ocrSuggestion.warnings && ocrSuggestion.warnings.length > 0 && (
                        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                          {ocrSuggestion.warnings.map((warning) => (
                            <p key={warning}>- {warning}</p>
                          ))}
                        </div>
                      )}
                      <p className="mt-3 text-xs text-muted-foreground">
                        Al guardar, ContabFlow usará estos datos revisados para inventario, asiento automático y Formulario 104.
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="overflow-hidden border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <CardTitle>Productos del proveedor</CardTitle>
                    <CardDescription>
                      Muestra stock, último precio, última compra y precio de venta actual.
                    </CardDescription>
                  </div>
                  {proveedorSeleccionado && (
                    <Badge variant="outline" className="w-fit">
                      {proveedorSeleccionado.nombre}
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="relative mb-4">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={busqueda}
                    onChange={(event) => setBusqueda(event.target.value)}
                    placeholder="Buscar por código, nombre o categoría..."
                    className="pl-9"
                  />
                </div>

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
                      Al seleccionar un proveedor verás los productos vinculados y podrás agregarlos a la compra.
                    </AlertDescription>
                  </Alert>
                ) : productosDelProveedor.length === 0 ? (
                  <Alert>
                    <PackagePlus className="h-4 w-4" />
                    <AlertTitle>Sin productos vinculados</AlertTitle>
                    <AlertDescription>
                      No hay productos asociados a este proveedor. Puedes vincularlos desde Inventario o agregarlos al guardar una compra futura.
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
                        {productosDelProveedor.map((producto) => {
                          const stats = productoStats.get(producto.id);
                          const lastPrice =
                            stats?.precio ||
                            numberValue(producto.ultimo_precio_compra) ||
                            numberValue(producto.precio_compra_unitario);
                          const lastDate = stats?.fecha || producto.ultima_compra_at || null;
                          return (
                            <TableRow key={producto.id}>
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
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="overflow-hidden border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                <CardTitle>Facturas registradas</CardTitle>
                <CardDescription>
                  Busca una compra por factura, proveedor, RUC o producto y consulta su imagen adjunta.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={busquedaFactura}
                    onChange={(event) => setBusquedaFactura(event.target.value)}
                    placeholder="Buscar factura, proveedor, RUC o producto..."
                    className="pl-9"
                  />
                </div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  <div className="space-y-2">
                    <Label>Proveedor</Label>
                    <Select value={historialProveedorId} onValueChange={setHistorialProveedorId}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos los proveedores</SelectItem>
                        {proveedores.map((proveedor) => (
                          <SelectItem key={proveedor.id} value={proveedor.id}>
                            {proveedor.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Estado</Label>
                    <Select value={historialEstado} onValueChange={setHistorialEstado}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos los estados</SelectItem>
                        <SelectItem value="pendiente">Pendiente</SelectItem>
                        <SelectItem value="pagada">Pagada</SelectItem>
                        <SelectItem value="anulada">Anulada</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-2">
                      <Label>Desde</Label>
                      <Input
                        type="date"
                        value={historialFechaDesde}
                        onChange={(event) => setHistorialFechaDesde(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Hasta</Label>
                      <Input
                        type="date"
                        value={historialFechaHasta}
                        onChange={(event) => setHistorialFechaHasta(event.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-2">
                      <Label>Monto min.</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={historialMontoMin}
                        onChange={(event) => setHistorialMontoMin(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Monto max.</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={historialMontoMax}
                        onChange={(event) => setHistorialMontoMax(event.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full rounded-[3px]"
                      onClick={() => {
                        const currentMonth = getCurrentMonthRange();
                        setBusquedaFactura('');
                        setHistorialProveedorId('todos');
                        setHistorialEstado('todos');
                        setHistorialFechaDesde(currentMonth.from);
                        setHistorialFechaHasta(currentMonth.to);
                        setHistorialMontoMin('');
                        setHistorialMontoMax('');
                      }}
                    >
                      Limpiar filtros
                    </Button>
                  </div>
                </div>

                {comprasFiltradas.length === 0 ? (
                  <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                    No hay compras para los filtros aplicados.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {comprasFiltradas.map((compra) => (
                      <div key={compra.id} className="flex gap-3 rounded-md border p-3">
                        <InvoiceImagePreview
                          companyId={companyId}
                          pathname={compra.facturaImagenPathname}
                          alt={`Factura ${compra.numeroDocumento ?? compra.id}`}
                          getToken={getUserToken}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-semibold">
                                {compra.numeroDocumento || 'Factura sin número'}
                              </p>
                              <p className="truncate text-sm text-muted-foreground">
                                {compra.proveedorNombre || 'Proveedor no registrado'}
                              </p>
                            </div>
                            <div className="flex flex-wrap justify-end gap-2">
                              {compra.documentStatus === 'Corregido' && (
                                <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
                                  Corregida
                                </Badge>
                              )}
                              <Badge variant={compra.facturaImagenPathname ? 'default' : 'outline'}>
                                {compra.facturaImagenPathname ? 'Con imagen' : 'Sin imagen'}
                              </Badge>
                            </div>
                          </div>
                          <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-3">
                            <span>Fecha: {compra.fecha || 'sin fecha'}</span>
                            <span>Total: {formatCurrency(numberValue(compra.total))}</span>
                            <span>Estado: {compra.estado || 'sin estado'}</span>
                          </div>
                          {compra.facturaImagenNombre && (
                            <p className="mt-2 truncate text-xs text-muted-foreground">
                              Archivo: {compra.facturaImagenNombre}
                            </p>
                          )}
                          <div className="mt-3 flex justify-end">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="rounded-[3px]"
                              onClick={() => setCompraDetalle(compra)}
                            >
                              <Eye className="mr-2 h-4 w-4" />
                              Ver detalle
                            </Button>
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="ml-2 rounded-[3px]"
                            >
                              <Link href={`/compras/${compra.id}`}>
                                <ExternalLink className="mr-2 h-4 w-4" />
                                Ficha
                              </Link>
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="overflow-hidden border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                <CardTitle>Detalle de compra</CardTitle>
                <CardDescription>
                  Registra nuevo costo y precio de venta por producto.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert className="border-blue-200 bg-blue-50 text-blue-900">
                  <FileCheck2 className="h-4 w-4 text-blue-700" />
                  <AlertTitle>Contabilidad automática</AlertTitle>
                  <AlertDescription>
                    Al registrar la compra se genera el asiento en Libro Diario: inventario al debe, IVA en compras al debe y la forma de pago al haber.
                  </AlertDescription>
                </Alert>

                <div className="space-y-2">
                  <Label>Forma de pago</Label>
                  <Select value={formaPago} onValueChange={(value) => setFormaPago(value as typeof formaPago)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem key={method.value} value={method.value}>
                          {method.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {lineas.length === 0 ? (
                  <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Agrega productos del proveedor para registrar la compra.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {lineas.map((linea) => (
                      <div key={linea.id} className="rounded-[5px] border p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{linea.nombre}</p>
                            <p className="text-xs text-muted-foreground">
                              {linea.codigo} | stock actual {linea.stockActual.toLocaleString('es-EC')} {linea.unidad}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Último costo: {formatCurrency(linea.ultimoPrecioCompra)} | Última compra: {linea.ultimaCompra || 'sin registro'}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            onClick={() => removeLine(linea.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>

                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">Cantidad</span>
                            <Input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={linea.cantidad}
                              onChange={(event) =>
                                updateLine(linea.id, 'cantidad', Number(event.target.value) || 0)
                              }
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">Precio compra</span>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={linea.precioCompra}
                              onChange={(event) =>
                                updateLine(linea.id, 'precioCompra', Number(event.target.value) || 0)
                              }
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">Precio venta</span>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={linea.precioVenta}
                              onChange={(event) =>
                                updateLine(linea.id, 'precioVenta', Number(event.target.value) || 0)
                              }
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">IVA %</span>
                            <Input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              value={linea.ivaPorcentaje}
                              onChange={(event) =>
                                updateLine(linea.id, 'ivaPorcentaje', Number(event.target.value) || 0)
                              }
                            />
                          </label>
                        </div>

                        <div className="mt-3 flex justify-between rounded-md bg-muted px-3 py-2 text-sm">
                          <span>Subtotal línea</span>
                          <span className="font-semibold">
                            {formatCurrency(linea.cantidad * linea.precioCompra)}
                          </span>
                        </div>
                      </div>
                    ))}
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
                    <span className="text-muted-foreground">IVA compras</span>
                    <span className="font-medium">{formatCurrency(iva)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-lg font-bold">
                    <span>Total</span>
                    <span className="text-primary">{formatCurrency(total)}</span>
                  </div>
                </div>
                <Button
                  onClick={guardarCompra}
                  className="w-full rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                  disabled={!canWritePurchases || loading || saving || ocrLoading || !proveedorSeleccionado || lineas.length === 0}
                >
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <FileCheck2 className="mr-2 h-4 w-4" />
                  )}
                  Registrar compra
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
      </main>
      <Dialog open={Boolean(compraDetalle)} onOpenChange={(open) => !open && setCompraDetalle(null)}>
        <DialogContent className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-5xl overflow-y-auto sm:max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>Detalle de factura de compra</DialogTitle>
            <DialogDescription>
              Consulta el documento, productos, asiento contable e imagen vinculada.
            </DialogDescription>
          </DialogHeader>

          {compraDetalle && (() => {
            const taxImpact = getPurchaseTaxImpact(compraDetalle);
            const accountingRows = getPurchaseAccountingRows(
              compraDetalle,
              cuentas,
              compraDetalle.formaPago
            );

            return (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
                <div className="space-y-4">
                <div className="rounded-md border p-4">
                  <p className="text-sm text-muted-foreground">Factura / referencia</p>
                  <p className="mt-1 text-xl font-semibold">
                    {compraDetalle.numeroDocumento || 'Sin número'}
                  </p>
                  <div className="mt-4 space-y-2 text-sm">
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Proveedor</span>
                      <span className="text-right font-medium">{compraDetalle.proveedorNombre || 'Sin proveedor'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">RUC</span>
                      <span className="text-right">{compraDetalle.proveedorRuc || 'No registrado'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Fecha</span>
                      <span>{compraDetalle.fecha || 'Sin fecha'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Forma de pago</span>
                      <span className="capitalize">{compraDetalle.formaPago || 'No registrada'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Estado</span>
                      <Badge variant="outline">{compraDetalle.estado || 'Sin estado'}</Badge>
                    </div>
                  </div>
                </div>

                  <div className="rounded-md border p-4">
                  <p className="mb-3 font-semibold">Imagen de la factura</p>
                  <button
                    type="button"
                    className="block w-full text-left"
                    disabled={!compraDetalle.facturaImagenPathname}
                    onClick={() => setImageViewerCompra(compraDetalle)}
                  >
                    <InvoiceImagePreview
                      companyId={companyId}
                      pathname={compraDetalle.facturaImagenPathname}
                      alt={`Factura ${compraDetalle.numeroDocumento ?? compraDetalle.id}`}
                      getToken={getUserToken}
                      className="h-72 w-full"
                      placeholderClassName="h-72 w-full"
                    />
                  </button>
                  <p className="mt-2 truncate text-xs text-muted-foreground">
                    {compraDetalle.facturaImagenNombre || 'No hay imagen adjunta'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-[3px]"
                      disabled={!compraDetalle.facturaImagenPathname}
                      onClick={() => setImageViewerCompra(compraDetalle)}
                    >
                      <Eye className="mr-2 h-4 w-4" />
                      Ver ampliada
                    </Button>
                    <label className={`inline-flex cursor-pointer items-center rounded-[3px] border px-3 py-2 text-sm font-medium transition-colors ${
                      canWritePurchases && !updatingInvoiceImage
                        ? 'hover:border-[#1e61f0] hover:bg-blue-50 hover:text-[#1e61f0]'
                        : 'cursor-not-allowed opacity-50'
                    }`}>
                      <FileUp className="mr-2 h-4 w-4" />
                      Reemplazar
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        disabled={!canWritePurchases || updatingInvoiceImage}
                        onChange={(event) => {
                          void replaceCompraImage(compraDetalle, event.target.files?.[0] ?? null);
                          event.target.value = '';
                        }}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-[3px] text-destructive hover:text-destructive"
                      disabled={!canWritePurchases || updatingInvoiceImage || !compraDetalle.facturaImagenPathname}
                      onClick={() => void removeCompraImage(compraDetalle)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Eliminar
                    </Button>
                  </div>
                  </div>

                  <div className="rounded-md border p-4">
                  <p className="mb-3 font-semibold">Contabilidad automática</p>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Estado contable</span>
                      <Badge variant={compraDetalle.accountingStatus === 'contabilizado' ? 'default' : 'outline'}>
                        {compraDetalle.accountingStatus || 'pendiente'}
                      </Badge>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Asiento</span>
                      <span className="text-right font-mono text-xs">
                        {compraDetalle.journalEntryId || 'No generado'}
                      </span>
                    </div>
                    {compraDetalle.journalEntryId && (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="mt-2 w-full rounded-[3px]"
                      >
                        <Link href={`/libro-diario/${compraDetalle.journalEntryId}`}>
                          <ExternalLink className="mr-2 h-4 w-4" />
                          Abrir asiento
                        </Link>
                      </Button>
                    )}
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="mt-2 w-full rounded-[3px]"
                    >
                      <Link href={`/compras/${compraDetalle.id}`}>
                        <ExternalLink className="mr-2 h-4 w-4" />
                        Abrir ficha completa
                      </Link>
                    </Button>
                  </div>
                  </div>
                </div>

                <div className="space-y-4">
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Producto</TableHead>
                        <TableHead className="text-right">Cantidad</TableHead>
                        <TableHead className="text-right">Costo</TableHead>
                        <TableHead className="text-right">IVA %</TableHead>
                        <TableHead className="text-right">Subtotal</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(compraDetalle.items ?? []).map((item, index) => (
                        <TableRow key={`${compraDetalle.id}-${item.productoId ?? item.codigo ?? 'item'}-${index}`}>
                          <TableCell>
                            <p className="font-medium">{item.nombre || 'Producto sin nombre'}</p>
                            <p className="text-xs text-muted-foreground">{item.codigo || item.productoId || 'Sin código'}</p>
                          </TableCell>
                          <TableCell className="text-right">
                            {numberValue(item.cantidad).toLocaleString('es-EC')} {item.unidad || 'u'}
                          </TableCell>
                          <TableCell className="text-right">{formatCurrency(numberValue(item.precioCompra))}</TableCell>
                          <TableCell className="text-right">{numberValue(item.ivaPorcentaje).toLocaleString('es-EC')}%</TableCell>
                          <TableCell className="text-right">{formatCurrency(purchaseItemSubtotal(item))}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="ml-auto w-full max-w-sm space-y-2 rounded-md border p-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span className="font-medium">{formatCurrency(numberValue(compraDetalle.subtotal))}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">IVA compras</span>
                    <span className="font-medium">{formatCurrency(numberValue(compraDetalle.iva))}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-lg font-bold">
                    <span>Total</span>
                    <span>{formatCurrency(numberValue(compraDetalle.total))}</span>
                  </div>
                </div>
                </div>
              </div>

              <div className="grid gap-4 xl:grid-cols-3">
                <div className="rounded-md border p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">Impacto en inventario</p>
                      <p className="text-xs text-muted-foreground">Entrada de unidades y actualización de costos.</p>
                    </div>
                    <Badge variant="outline">Inventario</Badge>
                  </div>
                  <div className="mt-4 space-y-3">
                    {(compraDetalle.items ?? []).map((item, index) => {
                      const product = productos.find((producto) => producto.id === item.productoId);
                      return (
                        <div key={`${compraDetalle.id}-${item.productoId ?? item.codigo ?? 'item'}-${index}-inventory`} className="rounded-md bg-muted/50 p-3 text-sm">
                          <div className="flex justify-between gap-3">
                            <span className="font-medium">{item.nombre || 'Producto sin nombre'}</span>
                            <span className="text-green-700">+{numberValue(item.cantidad).toLocaleString('es-EC')} {item.unidad || product?.unidad_medida || 'u'}</span>
                          </div>
                          <div className="mt-2 grid gap-1 text-xs text-muted-foreground">
                            <span>Stock actual: {numberValue(product?.cantidad).toLocaleString('es-EC')} {product?.unidad_medida || item.unidad || 'u'}</span>
                            <span>Costo registrado: {formatCurrency(numberValue(item.precioCompra))}</span>
                            <span>Precio venta actualizado: {formatCurrency(numberValue(item.precioVenta))}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-md border p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">Asiento contable generado</p>
                      <p className="text-xs text-muted-foreground">Resumen del asiento automático de compra.</p>
                    </div>
                    <Badge variant={compraDetalle.accountingStatus === 'contabilizado' ? 'default' : 'outline'}>
                      {compraDetalle.accountingStatus || 'pendiente'}
                    </Badge>
                  </div>
                  <div className="mt-4 overflow-hidden rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Cuenta</TableHead>
                          <TableHead className="text-right">Debe</TableHead>
                          <TableHead className="text-right">Haber</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {accountingRows.map((row) => (
                          <TableRow key={row.label}>
                            <TableCell>
                              <p className="font-medium">{row.account?.name || row.label}</p>
                              <p className="text-xs text-muted-foreground">{row.account?.code || 'Cuenta no encontrada'}</p>
                            </TableCell>
                            <TableCell className="text-right">{row.debe > 0 ? formatCurrency(row.debe) : '-'}</TableCell>
                            <TableCell className="text-right">{row.haber > 0 ? formatCurrency(row.haber) : '-'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                <div className="rounded-md border p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">Impacto tributario IVA 104</p>
                      <p className="text-xs text-muted-foreground">Casilleros alimentados por esta compra.</p>
                    </div>
                    <Badge variant="outline">Formulario 104</Badge>
                  </div>
                  <div className="mt-4 space-y-3 text-sm">
                    <div className="flex justify-between gap-4 rounded-md bg-muted/50 p-3">
                      <span>Casillero 500 - compras gravadas</span>
                      <span className="font-semibold">{formatCurrency(taxImpact.base15)}</span>
                    </div>
                    <div className="flex justify-between gap-4 rounded-md bg-muted/50 p-3">
                      <span>Casillero 507 - compras 0%</span>
                      <span className="font-semibold">{formatCurrency(taxImpact.base0)}</span>
                    </div>
                    <div className="flex justify-between gap-4 rounded-md bg-muted/50 p-3">
                      <span>Casillero 529 - IVA compras</span>
                      <span className="font-semibold">{formatCurrency(taxImpact.ivaCalculado)}</span>
                    </div>
                    <div className="flex justify-between gap-4 rounded-md bg-blue-50 p-3 text-blue-900">
                      <span>Crédito tributario sugerido</span>
                      <span className="font-semibold">{formatCurrency(taxImpact.ivaCalculado)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            );
          })()}
        </DialogContent>
      </Dialog>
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

