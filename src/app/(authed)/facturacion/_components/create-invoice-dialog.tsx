'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { LocalScannerButton } from '@/components/documents/local-scanner-button';
import { MEDIOS_PAGO } from '@/lib/invoice-payment';
import { CostCenterSelect, type useCostCenter } from '@/components/cost-center-select';
import { FileUp, Loader2, Plus, Save, Send, Trash2 } from 'lucide-react';
import { formatCurrency, type PagoForm, type Cliente, type Empresa, type FacturaItem, type Producto } from '../_lib/invoice-utils';
import { PresentationSelect } from '@/components/presentation-select';

type CreateInvoiceDialogProps = {
  /** Centro de costo de la venta (ítem 65). */
  costCenter?: ReturnType<typeof useCostCenter>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  empresa: Empresa | null;
  selectedClient: Cliente | null;
  clientes: Cliente[];
  clienteId: string;
  setClienteId: (value: string) => void;
  fechaEmision: string;
  setFechaEmision: (value: string) => void;
  formaPago: PagoForm;
  setFormaPago: (value: PagoForm) => void;
  observaciones: string;
  setObservaciones: (value: string) => void;
  items: FacturaItem[];
  productos: Producto[];
  updateItem: (itemId: string, patch: Partial<FacturaItem>) => void;
  addItem: () => void;
  removeItem: (itemId: string) => void;
  sourceDocumentFile: File | null;
  handleSourceDocumentChange: (file: File | null) => void;
  totals: { subtotal: number; totalDescuento: number; iva: number; total: number };
  isSaving: boolean;
  activeCompanyId?: string | null;
  handleSave: () => void;
  /** Guarda y envía al SRI en un solo paso. */
  handleSaveAndEmit: () => void;
};

export function CreateInvoiceDialog({
  costCenter, open, onOpenChange, empresa, selectedClient, clientes, clienteId, setClienteId, fechaEmision, setFechaEmision,
  formaPago, setFormaPago, observaciones, setObservaciones, items, productos, updateItem, addItem, removeItem,
  sourceDocumentFile, handleSourceDocumentChange, totals, isSaving, activeCompanyId, handleSave, handleSaveAndEmit,
}: CreateInvoiceDialogProps) {
  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-7xl flex-col overflow-hidden p-0 sm:max-h-[calc(100vh-48px)] sm:w-[calc(100vw-48px)]">
          <DialogHeader className="shrink-0 px-4 pb-4 pt-5 sm:px-6 sm:pt-6">
            <DialogTitle className="font-headline text-xl sm:text-2xl">Nueva Factura</DialogTitle>
            <DialogDescription>
              Guarda una factura real en la base de datos. La emisión al SRI queda fuera de esta pantalla hasta tener backend dedicado.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-4 pb-4 sm:px-6 sm:pb-6">
            <div className="grid grid-cols-1 gap-4 lg:gap-8 md:grid-cols-5">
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
                      <Table className="min-w-[980px]">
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
                                      keywords: `${producto.codigo_principal} ${producto.nombre} ${producto.codigo_barras ?? ''}`,
                                    })),
                                  ]}
                                />
                                <PresentationSelect
                                  product={productos.find((product) => product.id === item.productoId)}
                                  value={item.presentacionId}
                                  quantity={item.cantidad}
                                  onChange={(presentacionId) => updateItem(item.id, { presentacionId })}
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
                        <Label htmlFor="condicion-pago">Condición de pago</Label>
                        <Select
                          value={formaPago.condicion}
                          onValueChange={(value) => setFormaPago({ ...formaPago, condicion: value as PagoForm['condicion'] })}
                        >
                          <SelectTrigger id="condicion-pago">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="contado">Contado (se cobra al autorizarse)</SelectItem>
                            <SelectItem value="credito">Crédito (queda por cobrar)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="medio-pago">Medio de pago</Label>
                        <Select
                          value={formaPago.medio}
                          onValueChange={(value) => setFormaPago({ ...formaPago, medio: value as PagoForm['medio'] })}
                        >
                          <SelectTrigger id="medio-pago">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(MEDIOS_PAGO).map(([key, medio]) => (
                              <SelectItem key={key} value={key}>
                                {medio.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {formaPago.condicion === 'credito' && (
                        <div className="space-y-2">
                          <Label htmlFor="plazo-dias">Plazo (días)</Label>
                          <Input
                            id="plazo-dias"
                            type="number"
                            min={1}
                            max={365}
                            value={formaPago.plazoDias}
                            onChange={(event) =>
                              setFormaPago({ ...formaPago, plazoDias: Math.max(1, Math.min(365, Math.trunc(Number(event.target.value) || 1))) })
                            }
                          />
                        </div>
                      )}
                    </div>
                    {costCenter ? <CostCenterSelect state={costCenter} className="mt-4" /> : null}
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

          <DialogFooter className="shrink-0 flex-col-reverse gap-2 border-t bg-background px-4 py-4 sm:flex-row sm:px-6">
            <Button variant="outline" className="w-full sm:w-auto" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              variant="outline"
              onClick={handleSave}
              disabled={isSaving || !activeCompanyId}
              className="w-full sm:w-auto"
            >
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Guardar borrador
            </Button>
            <Button
              onClick={handleSaveAndEmit}
              disabled={isSaving || !activeCompanyId}
              className="w-full bg-[#1e61f0] hover:bg-[#1e61f0]/90 sm:w-auto"
            >
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Procesando...
                </>
              ) : (
                <>
                  <Send className="mr-2 h-4 w-4" />
                  Guardar y emitir al SRI
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
