'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  CalendarDays,
  FileCheck2,
  FileImage,
  FileSearch,
  Loader2,
  Lock,
  PackagePlus,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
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
import { InvoiceImagePreview } from './_components/invoice-image-preview';
import { PurchaseDetailDialog } from './_components/purchase-detail-dialog';
import { PurchaseHistorySection } from './_components/purchase-history-section';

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
      />      <Dialog open={Boolean(imageViewerCompra)} onOpenChange={(open) => !open && setImageViewerCompra(null)}>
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





