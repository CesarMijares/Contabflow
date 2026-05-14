'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  ExternalLink,
  FileImage,
  FileSearch,
  FilePenLine,
  Loader2,
  PackageCheck,
  Receipt,
  RotateCcw,
} from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { evaluateAccess } from '@/lib/access-control';

type Cuenta = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type Producto = {
  id: string;
  nombre?: string;
  unidad_medida?: string;
  cantidad?: number;
};

type Compra = {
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
  documentCorrectionReason?: string | null;
  originalDocument?: {
    proveedorNombre?: string | null;
    proveedorRuc?: string | null;
    fecha?: string | null;
    numeroDocumento?: string | null;
  } | null;
  facturaImagenPathname?: string | null;
  facturaImagenNombre?: string | null;
  accountingStatus?: string | null;
  journalEntryId?: string | null;
  reverseEntryId?: string | null;
  reversalJournalEntryId?: string | null;
  canceledAt?: unknown;
  canceledBy?: string | null;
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

type Payment = {
  id: string;
  amount?: number;
  date?: string;
  method?: string;
  reference?: string | null;
  journalEntryId?: string | null;
  reversalJournalEntryId?: string | null;
  status?: string | null;
};

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numberValue(value));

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

const purchaseItemSubtotal = (item: NonNullable<Compra['items']>[number]) => {
  const directSubtotal = numberValue(item.subtotal);
  if (directSubtotal > 0) return directSubtotal;
  return numberValue(item.cantidad) * numberValue(item.precioCompra);
};

const purchaseItemIva = (item: NonNullable<Compra['items']>[number]) =>
  purchaseItemSubtotal(item) * (numberValue(item.ivaPorcentaje) / 100);

const getPurchaseTaxImpact = (compra: Compra) => {
  const items = compra.items ?? [];
  const base15 = items
    .filter((item) => numberValue(item.ivaPorcentaje) > 0)
    .reduce((sum, item) => sum + purchaseItemSubtotal(item), 0);
  const base0 = items
    .filter((item) => numberValue(item.ivaPorcentaje) <= 0)
    .reduce((sum, item) => sum + purchaseItemSubtotal(item), 0);
  const ivaCalculado = items.reduce((sum, item) => sum + purchaseItemIva(item), 0);

  return { base15, base0, ivaCalculado };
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

const getPurchaseAccountingRows = (
  compra: Compra,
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
    { account: inventoryAccount, label: 'Inventario / mercaderia', debe: numberValue(compra.subtotal), haber: 0 },
    { account: ivaAccount, label: 'IVA en compras', debe: numberValue(compra.iva), haber: 0 },
    {
      account: creditAccount,
      label: formaPago === 'credito' ? 'Cuentas por pagar proveedor' : formaPago === 'efectivo' ? 'Caja' : 'Bancos',
      debe: 0,
      haber: numberValue(compra.total),
    },
  ];
};

function InvoiceImage({
  companyId,
  pathname,
  alt,
  getToken,
}: {
  companyId?: string | null;
  pathname?: string | null;
  alt: string;
  getToken: () => Promise<string>;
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
          { headers: { Authorization: `Bearer ${token}` } }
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
      <div className="flex min-h-[420px] w-full items-center justify-center rounded-md border border-dashed bg-muted text-muted-foreground">
        <FileImage className="h-8 w-8" />
      </div>
    );
  }

  return (
    <a href={src} target="_blank" rel="noreferrer" title="Abrir imagen">
      <Image
        src={src}
        alt={alt}
        width={1200}
        height={900}
        unoptimized
        className="max-h-[72vh] min-h-[420px] w-full rounded-md border object-contain"
      />
    </a>
  );
}

export default function CompraDetallePage() {
  const params = useParams<{ id: string }>();
  const compraId = typeof params?.id === 'string' ? params.id : '';
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const [compra, setCompra] = useState<Compra | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [reversingPaymentId, setReversingPaymentId] = useState<string | null>(null);
  const [isCorrectionOpen, setIsCorrectionOpen] = useState(false);
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionForm, setCorrectionForm] = useState({
    numeroDocumento: '',
    proveedorNombre: '',
    proveedorRuc: '',
    fecha: '',
    reason: '',
  });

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
  const isCanceled = (compra?.estado ?? '').toLowerCase() === 'anulada';

  const loadCompra = useCallback(async () => {
    if (!companyId || !compraId || !user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/compras/${compraId}/detail?companyId=${encodeURIComponent(companyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar la compra.');
      }

      setLoadError(null);
      setCompra(result.compra ?? null);
      setProductos(result.productos ?? []);
      setCuentas(result.cuentas ?? []);
      setPayments(result.payments ?? []);
    } catch (error: any) {
      const message = error.message || 'Revisa permisos, plan o empresa activa.';
      setLoadError(message);
      setCompra(null);
      setProductos([]);
      setCuentas([]);
      setPayments([]);
      toast({
        variant: 'destructive',
        title: 'No se pudo cargar la compra',
        description: message,
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, compraId, toast, user]);

  useEffect(() => {
    void loadCompra();
  }, [loadCompra]);

  const taxImpact = useMemo(() => (compra ? getPurchaseTaxImpact(compra) : null), [compra]);
  const accountingRows = useMemo(
    () => (compra ? getPurchaseAccountingRows(compra, cuentas, compra.formaPago) : []),
    [compra, cuentas]
  );

  const cancelPurchase = async () => {
    if (!companyId || !user || !compra || isCanceled) return;

    if (!canWritePurchases) {
      toast({
        variant: 'destructive',
        title: 'Acceso restringido',
        description: purchaseAccess.reason || 'Tu rol o plan actual no permite anular compras.',
      });
      return;
    }

    const confirmed = confirm(
      'Deseas anular esta compra? Se descontara el inventario y se generara el reverso contable si existe asiento publicado.'
    );
    if (!confirmed) return;

    setCanceling(true);
    try {
      const token = await getUserToken();
      const response = await fetch(`/api/compras/${compra.id}/void`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          reason: 'Anulacion manual desde ficha de compra',
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo anular la compra.');
      }

      toast({
        title: 'Compra anulada',
        description: result.reverseEntryId
          ? `Se desconto inventario y se genero reverso ${result.reverseEntryId}.`
          : 'Se desconto inventario y la compra quedo anulada.',
      });

      await loadCompra();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo anular la compra',
        description: error.message || 'Revisa el asiento, el periodo contable o los permisos.',
      });
    } finally {
      setCanceling(false);
    }
  };

  const reversePayment = async (payment: Payment) => {
    if (!companyId || !user || !payment.id) return;

    if (!canWritePurchases) {
      toast({
        variant: 'destructive',
        title: 'Acceso restringido',
        description: purchaseAccess.reason || 'Tu rol o plan actual no permite reversar pagos.',
      });
      return;
    }

    const confirmed = confirm(
      `Deseas reversar este pago por ${formatCurrency(payment.amount)}? Se generara un asiento inverso y el saldo de la compra quedara pendiente nuevamente.`
    );
    if (!confirmed) return;

    setReversingPaymentId(payment.id);
    try {
      const token = await getUserToken();
      const response = await fetch(`/api/accounts-payable/payments/${payment.id}/reverse`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'No se pudo reversar el pago.');
      }

      toast({
        title: 'Pago reversado',
        description: `Se genero el asiento inverso ${result.reversalEntryId}.`,
      });
      await loadCompra();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo reversar el pago',
        description: error.message || 'Revisa permisos, plan o asiento original.',
      });
    } finally {
      setReversingPaymentId(null);
    }
  };

  const openCorrectionDialog = () => {
    if (!compra) return;
    setCorrectionForm({
      numeroDocumento: compra.numeroDocumento ?? '',
      proveedorNombre: compra.proveedorNombre ?? '',
      proveedorRuc: compra.proveedorRuc ?? '',
      fecha: compra.fecha ?? new Date().toISOString().slice(0, 10),
      reason: compra.documentCorrectionReason ?? 'Factura corregida por el proveedor.',
    });
    setIsCorrectionOpen(true);
  };

  const saveDocumentCorrection = async () => {
    if (!companyId || !user || !compra || isCanceled) return;

    if (!canWritePurchases) {
      toast({
        variant: 'destructive',
        title: 'Acceso restringido',
        description: purchaseAccess.reason || 'Tu rol o plan actual no permite corregir documentos.',
      });
      return;
    }

    setSavingCorrection(true);
    try {
      const token = await getUserToken();
      const response = await fetch(`/api/compras/${compra.id}/replace-document`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          numeroDocumento: correctionForm.numeroDocumento,
          proveedorNombre: correctionForm.proveedorNombre,
          proveedorRuc: correctionForm.proveedorRuc,
          fecha: correctionForm.fecha,
          reason: correctionForm.reason,
        }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'No se pudo corregir el documento.');
      }

      toast({
        title: 'Documento corregido',
        description: 'La compra usará el nuevo comprobante para trazabilidad tributaria y Formulario 104.',
      });
      setIsCorrectionOpen(false);
      await loadCompra();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo corregir el documento',
        description: error.message || 'Revisa los datos del nuevo comprobante.',
      });
    } finally {
      setSavingCorrection(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Detalle de compra
            </h1>
            <p className="text-sm text-muted-foreground">
              Ficha completa de factura, inventario, asiento e impacto tributario.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {compra && !isCanceled && (
            <Button
              type="button"
              variant="outline"
              className="rounded-[3px]"
              disabled={!canWritePurchases}
              onClick={openCorrectionDialog}
            >
              <FilePenLine className="mr-2 h-4 w-4" />
              Corregir documento
            </Button>
          )}
          {compra && !isCanceled && (
            <Button
              type="button"
              variant="outline"
              className="rounded-[3px] text-destructive hover:text-destructive"
              disabled={!canWritePurchases || canceling}
              onClick={() => void cancelPurchase()}
            >
              {canceling ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="mr-2 h-4 w-4" />
              )}
              Anular compra
            </Button>
          )}
          <Button asChild variant="outline" className="rounded-[3px]">
            <Link href="/compras">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a compras
            </Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl">
          {loading ? (
            <Card>
              <CardContent className="space-y-4 p-6">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-5 w-96" />
                <Skeleton className="h-96 w-full" />
              </CardContent>
            </Card>
          ) : !compra || !taxImpact ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 p-10 text-center">
                <FileSearch className="h-10 w-10 text-muted-foreground" />
                <div>
                  <p className="text-lg font-semibold text-foreground">
                    {loadError ? 'No se pudo abrir la compra' : 'Compra no encontrada'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {loadError || 'El documento solicitado no existe o no pertenece a la empresa activa.'}
                  </p>
                </div>
                <Button asChild variant="outline">
                  <Link href="/compras">Volver a Compras</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6">
              {isCanceled && (
                <Alert className="border-red-200 bg-red-50 text-red-900">
                  <RotateCcw className="h-4 w-4 text-red-700" />
                  <AlertTitle>Compra anulada</AlertTitle>
                  <AlertDescription>
                    Esta compra ya fue anulada. El inventario fue descontado y el asiento original fue reversado cuando existia asiento publicado.
                  </AlertDescription>
                </Alert>
              )}
              {compra.documentStatus === 'Corregido' && (
                <Alert className="border-blue-200 bg-blue-50 text-blue-900">
                  <FilePenLine className="h-4 w-4 text-blue-700" />
                  <AlertTitle>Documento corregido</AlertTitle>
                  <AlertDescription>
                    Esta compra conserva su asiento e inventario, pero usa el comprobante corregido para trazabilidad tributaria y Formulario 104.
                  </AlertDescription>
                </Alert>
              )}
              {!canWritePurchases && !isCanceled && (
                <Alert className="border-amber-200 bg-amber-50 text-amber-900">
                  <AlertTitle>Anulacion bloqueada</AlertTitle>
                  <AlertDescription>
                    {purchaseAccess.reason || 'Tu rol o plan actual no permite anular compras.'}
                  </AlertDescription>
                </Alert>
              )}
              <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
                <div className="space-y-6">
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Receipt className="h-5 w-5" />
                        Documento
                      </CardTitle>
                      <CardDescription>Datos principales de la factura de compra.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <div>
                        <p className="text-muted-foreground">Factura / referencia</p>
                        <p className="text-xl font-semibold">{compra.numeroDocumento || 'Sin numero'}</p>
                      </div>
                      <Separator />
                      <InfoRow label="Proveedor" value={compra.proveedorNombre || 'Sin proveedor'} />
                      <InfoRow label="RUC" value={compra.proveedorRuc || 'No registrado'} />
                      <InfoRow label="Fecha" value={compra.fecha || 'Sin fecha'} />
                      <InfoRow label="Forma de pago" value={compra.formaPago || 'No registrada'} />
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">Estado</span>
                        <div className="flex flex-wrap justify-end gap-2">
                          <Badge variant="outline">{compra.estado || 'Sin estado'}</Badge>
                          {compra.documentStatus === 'Corregido' && (
                            <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
                              Documento corregido
                            </Badge>
                          )}
                        </div>
                      </div>
                      {compra.originalDocument && (
                        <div className="rounded-md border border-blue-100 bg-blue-50/70 p-3 text-xs text-blue-950">
                          <p className="font-semibold">Documento original reemplazado</p>
                          <p className="mt-1">
                            {compra.originalDocument.numeroDocumento || 'Sin número'} - {compra.originalDocument.proveedorNombre || 'Sin proveedor'}
                          </p>
                          <p>RUC: {compra.originalDocument.proveedorRuc || 'No registrado'}</p>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Imagen de factura</CardTitle>
                      <CardDescription>
                        {compra.facturaImagenNombre || 'No hay imagen adjunta'}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <InvoiceImage
                        companyId={companyId}
                        pathname={compra.facturaImagenPathname}
                        alt={`Factura ${compra.numeroDocumento ?? compra.id}`}
                        getToken={getUserToken}
                      />
                    </CardContent>
                  </Card>
                </div>

                <div className="space-y-6">
                  <Card>
                    <CardHeader>
                      <CardTitle>Productos comprados</CardTitle>
                      <CardDescription>
                        Cantidades, costos y valores tributarios por linea.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="overflow-hidden rounded-md border">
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
                            {(compra.items ?? []).map((item, index) => (
                              <TableRow key={`${compra.id}-${item.productoId ?? item.codigo ?? 'item'}-${index}`}>
                                <TableCell>
                                  <p className="font-medium">{item.nombre || 'Producto sin nombre'}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {item.codigo || item.productoId || 'Sin codigo'}
                                  </p>
                                </TableCell>
                                <TableCell className="text-right">
                                  {numberValue(item.cantidad).toLocaleString('es-EC')} {item.unidad || 'u'}
                                </TableCell>
                                <TableCell className="text-right">{formatCurrency(item.precioCompra)}</TableCell>
                                <TableCell className="text-right">
                                  {numberValue(item.ivaPorcentaje).toLocaleString('es-EC')}%
                                </TableCell>
                                <TableCell className="text-right">{formatCurrency(purchaseItemSubtotal(item))}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </CardContent>
                  </Card>

                  <div className="grid gap-4 md:grid-cols-3">
                    <MetricCard label="Subtotal" value={formatCurrency(compra.subtotal)} />
                    <MetricCard label="IVA compras" value={formatCurrency(compra.iva)} />
                    <MetricCard label="Total" value={formatCurrency(compra.total)} highlight />
                  </div>
                </div>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Historial de pagos</CardTitle>
                  <CardDescription>Pagos aplicados a esta compra.</CardDescription>
                </CardHeader>
                <CardContent>
                  {payments.length === 0 ? (
                    <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                      Aun no hay pagos aplicados.
                    </div>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {payments.map((payment) => (
                        <div key={payment.id} className="rounded-md border p-3 text-sm">
                          <div className="flex justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{formatCurrency(payment.amount)}</span>
                              {payment.status === 'reversed' && (
                                <Badge variant="outline" className="border-amber-200 text-amber-700">
                                  Reversado
                                </Badge>
                              )}
                            </div>
                            <span>{payment.date || 'Sin fecha'}</span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {payment.method || 'Metodo no registrado'} | {payment.reference || 'Sin referencia'}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {payment.journalEntryId && (
                              <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                <Link href={`/libro-diario/${payment.journalEntryId}`}>
                                  <ExternalLink className="mr-2 h-4 w-4" />
                                  Abrir asiento
                                </Link>
                              </Button>
                            )}
                            {payment.reversalJournalEntryId && (
                              <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                <Link href={`/libro-diario/${payment.reversalJournalEntryId}`}>
                                  <ExternalLink className="mr-2 h-4 w-4" />
                                  Abrir reverso
                                </Link>
                              </Button>
                            )}
                            {payment.status !== 'reversed' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-[3px] text-destructive hover:text-destructive"
                                disabled={!canWritePurchases || reversingPaymentId === payment.id}
                                onClick={() => void reversePayment(payment)}
                              >
                                {reversingPaymentId === payment.id ? (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                  <RotateCcw className="mr-2 h-4 w-4" />
                                )}
                                Reversar pago
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="grid gap-6 xl:grid-cols-3">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-3">
                      Impacto en inventario
                      <Badge variant="outline">Inventario</Badge>
                    </CardTitle>
                    <CardDescription>Entrada de unidades y actualizacion de costos.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {(compra.items ?? []).map((item, index) => {
                      const product = productos.find((producto) => producto.id === item.productoId);
                      return (
                        <div key={`${compra.id}-${item.productoId ?? item.codigo ?? 'item'}-${index}-inventory`} className="rounded-md bg-muted/50 p-3 text-sm">
                          <div className="flex justify-between gap-3">
                            <span className="font-medium">{item.nombre || 'Producto sin nombre'}</span>
                            <span className="text-green-700">
                              +{numberValue(item.cantidad).toLocaleString('es-EC')} {item.unidad || product?.unidad_medida || 'u'}
                            </span>
                          </div>
                          <div className="mt-2 grid gap-1 text-xs text-muted-foreground">
                            <span>
                              Stock actual: {numberValue(product?.cantidad).toLocaleString('es-EC')} {product?.unidad_medida || item.unidad || 'u'}
                            </span>
                            <span>Costo registrado: {formatCurrency(item.precioCompra)}</span>
                            <span>Precio venta actualizado: {formatCurrency(item.precioVenta)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-3">
                      Asiento contable
                      <Badge variant={compra.accountingStatus === 'contabilizado' ? 'default' : 'outline'}>
                        {compra.accountingStatus || 'pendiente'}
                      </Badge>
                    </CardTitle>
                    <CardDescription>Resumen del asiento automatico generado.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="overflow-hidden rounded-md border">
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
                                <p className="text-xs text-muted-foreground">
                                  {row.account?.code || 'Cuenta no encontrada'}
                                </p>
                              </TableCell>
                              <TableCell className="text-right">{row.debe > 0 ? formatCurrency(row.debe) : '-'}</TableCell>
                              <TableCell className="text-right">{row.haber > 0 ? formatCurrency(row.haber) : '-'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    {compra.journalEntryId && (
                      <Button asChild variant="outline" className="w-full rounded-[3px]">
                        <Link href={`/libro-diario/${compra.journalEntryId}`}>
                          <ExternalLink className="mr-2 h-4 w-4" />
                          Abrir asiento
                        </Link>
                      </Button>
                    )}
                    {(compra.reversalJournalEntryId || compra.reverseEntryId) && (
                      <Button asChild variant="outline" className="w-full rounded-[3px]">
                        <Link href={`/libro-diario/${compra.reversalJournalEntryId || compra.reverseEntryId}`}>
                          <ExternalLink className="mr-2 h-4 w-4" />
                          Abrir reverso
                        </Link>
                      </Button>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-3">
                      IVA mensual 104
                      <Badge variant="outline">Formulario 104</Badge>
                    </CardTitle>
                    <CardDescription>Casilleros alimentados por esta compra.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <TaxRow label="Casillero 500 - compras gravadas" value={taxImpact.base15} />
                    <TaxRow label="Casillero 507 - compras 0%" value={taxImpact.base0} />
                    <TaxRow label="Casillero 529 - IVA compras" value={taxImpact.ivaCalculado} />
                    <div className="flex justify-between gap-4 rounded-md bg-blue-50 p-3 text-blue-900">
                      <span>Credito tributario sugerido</span>
                      <span className="font-semibold">{formatCurrency(taxImpact.ivaCalculado)}</span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </div>
      </main>
      <Dialog open={isCorrectionOpen} onOpenChange={setIsCorrectionOpen}>
        <DialogContent className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-2xl overflow-y-auto sm:max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>Corregir documento de compra</DialogTitle>
            <DialogDescription>
              Usa este flujo cuando el proveedor reemplazó una factura emitida como consumidor final o con datos incorrectos. No genera nota de débito.
            </DialogDescription>
          </DialogHeader>

          <Alert className="border-amber-200 bg-amber-50 text-amber-900">
            <AlertTitle>Regla tributaria</AlertTitle>
            <AlertDescription>
              La nota de débito solo aplica para intereses, recargos o recuperación de costos. Para cambio de cliente/RUC se reemplaza el documento soporte.
            </AlertDescription>
          </Alert>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Nro. factura corregida</Label>
              <Input
                value={correctionForm.numeroDocumento}
                maxLength={18}
                onChange={(event) =>
                  setCorrectionForm((current) => ({
                    ...current,
                    numeroDocumento: normalizeDocumentNumber(event.target.value),
                  }))
                }
                placeholder="001-001-000000123"
              />
              <p className="text-xs text-muted-foreground">{correctionForm.numeroDocumento.length}/18 caracteres</p>
            </div>
            <div className="space-y-2">
              <Label>Fecha del comprobante</Label>
              <Input
                type="date"
                value={correctionForm.fecha}
                onChange={(event) =>
                  setCorrectionForm((current) => ({ ...current, fecha: event.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Proveedor / razón social</Label>
              <Input
                value={correctionForm.proveedorNombre}
                onChange={(event) =>
                  setCorrectionForm((current) => ({ ...current, proveedorNombre: event.target.value }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>RUC del proveedor</Label>
              <Input
                value={correctionForm.proveedorRuc}
                maxLength={13}
                onChange={(event) =>
                  setCorrectionForm((current) => ({
                    ...current,
                    proveedorRuc: event.target.value.replace(/\D/g, '').slice(0, 13),
                  }))
                }
                placeholder="13 dígitos"
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Motivo interno</Label>
              <Input
                value={correctionForm.reason}
                onChange={(event) =>
                  setCorrectionForm((current) => ({ ...current, reason: event.target.value }))
                }
                placeholder="Ej. proveedor reemplazó factura consumidor final"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-[3px]"
              disabled={savingCorrection}
              onClick={() => setIsCorrectionOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
              disabled={savingCorrection}
              onClick={() => void saveDocumentCorrection()}
            >
              {savingCorrection && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar corrección
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function MetricCard({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-3 p-4">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className={highlight ? 'text-xl font-bold text-primary' : 'text-xl font-semibold'}>
            {value}
          </p>
        </div>
        <PackageCheck className="h-5 w-5 text-muted-foreground" />
      </CardContent>
    </Card>
  );
}

function TaxRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-4 rounded-md bg-muted/50 p-3">
      <span>{label}</span>
      <span className="font-semibold">{formatCurrency(value)}</span>
    </div>
  );
}
