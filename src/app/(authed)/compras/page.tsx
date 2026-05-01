'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  CalendarDays,
  FileCheck2,
  Loader2,
  PackagePlus,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
} from 'lucide-react';
import { format } from 'date-fns';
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
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { db } from '@/lib/firebase';
import { createAuditRecordClient } from '@/lib/audit-client';
import { postJournalEntry } from '@/services/accounting-service';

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
  fecha?: string;
  items?: Array<{
    productoId?: string;
    precioCompra?: number;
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

  const proveedorSeleccionado = useMemo(
    () => proveedores.find((proveedor) => proveedor.id === proveedorId) ?? null,
    [proveedorId, proveedores]
  );

  const cargar = useCallback(async () => {
    if (!companyId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [proveedoresSnap, productosSnap, cuentasSnap, comprasSnap] = await Promise.all([
        getDocs(query(collection(db, 'companies', companyId, 'proveedores'), orderBy('nombre'))),
        getDocs(query(collection(db, 'companies', companyId, 'productos'), orderBy('nombre'))),
        getDocs(query(collection(db, 'companies', companyId, 'chart_of_accounts'), orderBy('code'))),
        getDocs(query(collection(db, 'companies', companyId, 'compras'), orderBy('createdAt', 'desc'))),
      ]);

      setProveedores(
        proveedoresSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          nombre: docSnap.data().nombre ?? docSnap.data().razon_social ?? '',
          ruc: docSnap.data().ruc ?? '',
          email: docSnap.data().email ?? '',
          telefono: docSnap.data().telefono ?? '',
          estado: docSnap.data().estado ?? 'Activo',
        }))
      );

      setProductos(
        productosSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data(),
        })) as Producto[]
      );

      setCuentas(
        cuentasSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          code: docSnap.data().code ?? docSnap.id,
          name: docSnap.data().name ?? '',
          type: docSnap.data().type ?? '',
          isActive: docSnap.data().isActive !== false,
          acceptsEntries: docSnap.data().acceptsEntries,
        }))
      );

      setComprasHistoricas(
        comprasSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          proveedorId: docSnap.data().proveedorId,
          fecha: docSnap.data().fecha,
          items: docSnap.data().items ?? [],
        }))
      );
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
  }, [companyId, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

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

    const accountsPayable = pickAccount(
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
      formaPago === 'credito'
        ? accountsPayable
        : formaPago === 'efectivo'
          ? cashAccount
          : bankAccount;

    if (!inventoryAccount || !ivaAccount || !creditAccount) {
      toast({
        variant: 'destructive',
        title: 'Plan de cuentas incompleto',
        description: 'Faltan cuentas para inventario, IVA en compras o forma de pago.',
      });
      return;
    }

    setSaving(true);
    try {
      const batch = writeBatch(db);
      const compraRef = doc(collection(db, 'companies', companyId, 'compras'));
      const now = new Date().toISOString();
      const normalizedDocumentNumber = normalizeDocumentNumber(numeroDocumento);

      batch.set(compraRef, {
        proveedorId: proveedorSeleccionado.id,
        proveedorNombre: proveedorSeleccionado.nombre,
        proveedorRuc: proveedorSeleccionado.ruc ?? '',
        fecha: fechaCompra,
        numeroDocumento: normalizedDocumentNumber || null,
        formaPago,
        subtotal,
        iva,
        total,
        estado: formaPago === 'credito' ? 'Pendiente' : 'Pagada',
        accountingStatus: 'pendiente',
        journalEntryId: null,
        items: validLines.map((linea) => ({
          productoId: linea.productId,
          codigo: linea.codigo,
          nombre: linea.nombre,
          unidad: linea.unidad,
          cantidad: linea.cantidad,
          precioCompra: linea.precioCompra,
          precioVenta: linea.precioVenta,
          ivaPorcentaje: linea.ivaPorcentaje,
          subtotal: linea.cantidad * linea.precioCompra,
        })),
        companyId,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });

      for (const linea of validLines) {
        const product = productos.find((item) => item.id === linea.productId);
        const proveedorIds = new Set(product?.proveedor_ids ?? []);
        const proveedorNombres = new Set(product?.proveedor_nombres ?? []);
        const proveedorRucs = new Set(product?.proveedor_rucs ?? []);
        proveedorIds.add(proveedorSeleccionado.id);
        proveedorNombres.add(proveedorSeleccionado.nombre);
        if (proveedorSeleccionado.ruc) proveedorRucs.add(proveedorSeleccionado.ruc);

        batch.update(doc(db, 'companies', companyId, 'productos', linea.productId), {
          cantidad: numberValue(product?.cantidad) + linea.cantidad,
          precio_compra_unitario: linea.precioCompra,
          ultimo_precio_compra: linea.precioCompra,
          ultima_compra_at: fechaCompra,
          ultimo_proveedor_id: proveedorSeleccionado.id,
          ultimo_proveedor_nombre: proveedorSeleccionado.nombre,
          precio_unitario: linea.precioVenta,
          proveedor_ids: Array.from(proveedorIds),
          proveedor_nombres: Array.from(proveedorNombres),
          proveedor_rucs: Array.from(proveedorRucs),
          proveedor_principal_id: product?.proveedor_principal_id || proveedorSeleccionado.id,
          proveedor_principal_nombre: product?.proveedor_principal_nombre || proveedorSeleccionado.nombre,
          updated_at: now,
        });

        batch.set(doc(collection(db, 'companies', companyId, 'purchase_price_history')), {
          compraId: compraRef.id,
          proveedorId: proveedorSeleccionado.id,
          proveedorNombre: proveedorSeleccionado.nombre,
          productoId: linea.productId,
          codigo: linea.codigo,
          nombre: linea.nombre,
          fecha: fechaCompra,
          cantidad: linea.cantidad,
          precioCompra: linea.precioCompra,
          precioVenta: linea.precioVenta,
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();

      const entry = {
        companyId,
        date: fechaCompra,
        description: `Compra a ${proveedorSeleccionado.nombre}${normalizedDocumentNumber ? ` según ${normalizedDocumentNumber}` : ''}`,
        reference: {
          module: 'purchases',
          operationId: compraRef.id,
        },
        lines: [
          {
            accountId: inventoryAccount.id,
            accountCode: inventoryAccount.code,
            accountName: inventoryAccount.name,
            debe: subtotal,
            haber: 0,
          },
          {
            accountId: ivaAccount.id,
            accountCode: ivaAccount.code,
            accountName: ivaAccount.name,
            debe: iva,
            haber: 0,
          },
          {
            accountId: creditAccount.id,
            accountCode: creditAccount.code,
            accountName: creditAccount.name,
            debe: 0,
            haber: total,
          },
        ],
      };

      let result: { entryId: string };
      try {
        result = await postJournalEntry(entry);
        await updateDoc(compraRef, {
          accountingStatus: 'contabilizado',
          journalEntryId: result.entryId,
          journalPostedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (accountingError: any) {
        await updateDoc(compraRef, {
          accountingStatus: 'error',
          accountingError: accountingError.message || 'No se pudo generar el asiento contable.',
          updatedAt: serverTimestamp(),
        });
        throw accountingError;
      }

      await createAuditRecordClient({
        firestore: db,
        companyId,
        user,
        profile: userProfile,
        action: 'CREAR',
        module: 'Compras',
        description: `Registró compra a ${proveedorSeleccionado.nombre} por ${formatCurrency(total)}. Asiento ${result.entryId}.`,
      });

      toast({
        title: 'Compra registrada',
        description: `Se actualizó inventario, precios e historial. Asiento ${result.entryId}.`,
      });

      setLineas([]);
      setNumeroDocumento('');
      setFormaPago('credito');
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

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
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
          disabled={loading || saving || !proveedorSeleccionado || lineas.length === 0}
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
        <div className="grid gap-6 xl:grid-cols-[1fr_480px]">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Proveedor y documento</CardTitle>
                <CardDescription>
                  Selecciona el proveedor para ver los productos que ofrece y su historial.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-2 xl:col-span-2">
                  <Label>Proveedor</Label>
                  <Select value={proveedorId} onValueChange={setProveedorId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar proveedor..." />
                    </SelectTrigger>
                    <SelectContent>
                      {proveedores.map((proveedor) => (
                        <SelectItem key={proveedor.id} value={proveedor.id}>
                          {proveedor.nombre} {proveedor.ruc ? `(${proveedor.ruc})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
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
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader>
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
                  disabled={loading || saving || !proveedorSeleccionado || lineas.length === 0}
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
    </div>
  );
}
