'use client';

import Link from 'next/link';
import { ExternalLink, Eye, FileUp, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { InvoiceImagePreview } from './invoice-image-preview';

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
  cantidad?: number;
  unidad_medida?: string;
};

type CompraHistorica = {
  id: string;
  proveedorNombre?: string;
  proveedorRuc?: string;
  fecha?: string;
  numeroDocumento?: string | null;
  subtotal?: number;
  iva?: number;
  total?: number;
  estado?: string;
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

type PurchaseDetailDialogProps = {
  compra: CompraHistorica | null;
  companyId?: string | null;
  productos: Producto[];
  cuentas: Cuenta[];
  canWritePurchases: boolean;
  updatingInvoiceImage: boolean;
  getToken: () => Promise<string>;
  onClose: () => void;
  onOpenImageViewer: (compra: CompraHistorica) => void;
  onReplaceImage: (compra: CompraHistorica, file: File | null) => void;
  onRemoveImage: (compra: CompraHistorica) => void;
};

const numberValue = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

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
  const ivaCalculado =
    items.length > 0
      ? items.reduce((sum, item) => sum + purchaseItemIva(item), 0)
      : numberValue(compra.iva);

  return { base15, base0, ivaCalculado };
};

const findAccount = (cuentas: Cuenta[], include: string[], fallbackType?: string) => {
  const normalizedTerms = include.map((term) => term.toLowerCase());
  return (
    cuentas.find((account) => {
      const haystack = `${account.code} ${account.name} ${account.type}`.toLowerCase();
      return (
        account.isActive &&
        account.acceptsEntries !== false &&
        normalizedTerms.every((term) => haystack.includes(term))
      );
    }) ??
    cuentas.find((account) => account.isActive && account.acceptsEntries !== false && account.type === fallbackType) ??
    null
  );
};

const getPurchaseAccountingRows = (
  compra: CompraHistorica,
  cuentas: Cuenta[],
  formaPago?: string | null
) => {
  const inventoryAccount =
    findAccount(cuentas, ['inventario'], 'ASSET') ??
    findAccount(cuentas, ['mercaderia'], 'ASSET') ??
    findAccount(cuentas, ['compras'], 'EXPENSE');
  const ivaAccount = findAccount(cuentas, ['iva', 'compras'], 'ASSET');
  const creditAccount =
    cuentas.find((c) => c.id === compra.paymentDetails?.cuentaId) ??
    (formaPago === 'credito'
      ? findAccount(cuentas, ['cuentas', 'pagar'], 'LIABILITY') ??
        findAccount(cuentas, ['proveedor'], 'LIABILITY')
      : formaPago === 'efectivo'
        ? findAccount(cuentas, ['caja'], 'ASSET')
        : findAccount(cuentas, ['banco'], 'ASSET'));

  return [
    {
      account: inventoryAccount,
      label: 'Inventario / compras',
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

export function PurchaseDetailDialog({
  compra,
  companyId,
  productos,
  cuentas,
  canWritePurchases,
  updatingInvoiceImage,
  getToken,
  onClose,
  onOpenImageViewer,
  onReplaceImage,
  onRemoveImage,
}: PurchaseDetailDialogProps) {
  const taxImpact = compra ? getPurchaseTaxImpact(compra) : null;
  const accountingRows = compra
    ? getPurchaseAccountingRows(compra, cuentas, compra.formaPago)
    : [];

  return (
    <Dialog open={Boolean(compra)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-5xl overflow-y-auto sm:max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>Detalle de factura de compra</DialogTitle>
          <DialogDescription>
            Consulta el documento, productos, asiento contable e imagen vinculada.
          </DialogDescription>
        </DialogHeader>

        {compra && taxImpact && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
              <div className="space-y-4">
                <div className="rounded-md border p-4">
                  <p className="text-sm text-muted-foreground">Factura / referencia</p>
                  <p className="mt-1 text-xl font-semibold">
                    {compra.numeroDocumento || 'Sin número'}
                  </p>
                  <div className="mt-4 space-y-2 text-sm">
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Proveedor</span>
                      <span className="text-right font-medium">{compra.proveedorNombre || 'Sin proveedor'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">RUC</span>
                      <span className="text-right">{compra.proveedorRuc || 'No registrado'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Fecha</span>
                      <span>{compra.fecha || 'Sin fecha'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Forma de pago</span>
                      <span className="capitalize">{compra.formaPago || 'No registrada'}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Estado</span>
                      <Badge variant="outline">{compra.estado || 'Sin estado'}</Badge>
                    </div>
                  </div>
                </div>

                <div className="rounded-md border p-4">
                  <p className="mb-3 font-semibold">Imagen de la factura</p>
                  <button
                    type="button"
                    className="block w-full text-left"
                    disabled={!compra.facturaImagenPathname}
                    onClick={() => onOpenImageViewer(compra)}
                  >
                    <InvoiceImagePreview
                      companyId={companyId}
                      pathname={compra.facturaImagenPathname}
                      alt={`Factura ${compra.numeroDocumento ?? compra.id}`}
                      getToken={getToken}
                      className="h-72 w-full"
                      placeholderClassName="h-72 w-full"
                    />
                  </button>
                  <p className="mt-2 truncate text-xs text-muted-foreground">
                    {compra.facturaImagenNombre || 'No hay imagen adjunta'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-[3px]"
                      disabled={!compra.facturaImagenPathname}
                      onClick={() => onOpenImageViewer(compra)}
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
                          onReplaceImage(compra, event.target.files?.[0] ?? null);
                          event.target.value = '';
                        }}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-[3px] text-destructive hover:text-destructive"
                      disabled={!canWritePurchases || updatingInvoiceImage || !compra.facturaImagenPathname}
                      onClick={() => onRemoveImage(compra)}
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
                      <Badge variant={compra.accountingStatus === 'contabilizado' ? 'default' : 'outline'}>
                        {compra.accountingStatus || 'pendiente'}
                      </Badge>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Asiento</span>
                      <span className="text-right font-mono text-xs">
                        {compra.journalEntryId || 'No generado'}
                      </span>
                    </div>
                    {compra.journalEntryId && (
                      <Button asChild variant="outline" size="sm" className="mt-2 w-full rounded-[3px]">
                        <Link href={`/libro-diario/${compra.journalEntryId}`}>
                          <ExternalLink className="mr-2 h-4 w-4" />
                          Abrir asiento
                        </Link>
                      </Button>
                    )}
                    <Button asChild variant="outline" size="sm" className="mt-2 w-full rounded-[3px]">
                      <Link href={`/compras/${compra.id}`}>
                        <ExternalLink className="mr-2 h-4 w-4" />
                        Abrir ficha completa
                      </Link>
                    </Button>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="overflow-x-auto rounded-md border">
                  <Table className="min-w-[760px]">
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
                    <span className="font-medium">{formatCurrency(numberValue(compra.subtotal))}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">IVA compras</span>
                    <span className="font-medium">{formatCurrency(numberValue(compra.iva))}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-lg font-bold">
                    <span>Total</span>
                    <span>{formatCurrency(numberValue(compra.total))}</span>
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
                  {(compra.items ?? []).map((item, index) => {
                    const product = productos.find((producto) => producto.id === item.productoId);
                    return (
                      <div key={`${compra.id}-${item.productoId ?? item.codigo ?? 'item'}-${index}-inventory`} className="rounded-md bg-muted/50 p-3 text-sm">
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
                  <Badge variant={compra.accountingStatus === 'contabilizado' ? 'default' : 'outline'}>
                    {compra.accountingStatus || 'pendiente'}
                  </Badge>
                </div>
                <div className="mt-4 overflow-x-auto rounded-md border">
                  <Table className="min-w-[560px]">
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
        )}
      </DialogContent>
    </Dialog>
  );
}
