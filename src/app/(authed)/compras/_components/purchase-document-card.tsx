import Image from 'next/image';
import { CalendarDays, FileCheck2, FileImage, FileSearch, Loader2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { LocalScannerButton } from '@/components/documents/local-scanner-button';

type Proveedor = {
  id: string;
  nombre: string;
  ruc?: string;
  email?: string;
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
  accountingPreview?: {
    form104: {
      compras15: number;
      compras0: number;
      ivaCompras: number;
    };
  };
  warnings?: string[];
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const numberValue = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeDocumentNumber = (value: string) => value.trim().slice(0, 18);

type PurchaseDocumentCardProps = {
  proveedores: Proveedor[];
  proveedorId: string;
  setProveedorId: (value: string) => void;
  fechaCompra: string;
  setFechaCompra: (value: string) => void;
  numeroDocumento: string;
  setNumeroDocumento: (value: string) => void;
  canWritePurchases: boolean;
  facturaImagePreview: string | null;
  facturaImageFile: File | null;
  handleFacturaImageChange: (file: File | null) => void;
  ocrLoading: boolean;
  ocrSuggestion: OcrSuggestion | null;
};

export function PurchaseDocumentCard({
  proveedores,
  proveedorId,
  setProveedorId,
  fechaCompra,
  setFechaCompra,
  numeroDocumento,
  setNumeroDocumento,
  canWritePurchases,
  facturaImagePreview,
  facturaImageFile,
  handleFacturaImageChange,
  ocrLoading,
  ocrSuggestion,
}: PurchaseDocumentCardProps) {
  return (
    <Card className="overflow-hidden border-blue-100">
      <CardHeader className="border-b border-blue-100 bg-blue-50/70">
        <CardTitle>Proveedor y documento</CardTitle>
        <CardDescription>
          Selecciona el proveedor para ver los productos que ofrece y su historial.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-x-6 gap-y-5 pt-6 md:grid-cols-2 xl:grid-cols-4">
        <div className="space-y-2.5 xl:col-span-2">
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
        <div className="space-y-2.5">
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
        <div className="space-y-2.5">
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
        <div className="space-y-3 xl:col-span-4">
          <Label>Documento de la factura de compra</Label>
          <div className="flex flex-col gap-3 rounded-md border border-dashed p-4 sm:flex-row sm:items-center">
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
  );
}
