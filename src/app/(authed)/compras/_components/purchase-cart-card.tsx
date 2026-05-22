'use client'

import { FileCheck2, Loader2, Trash2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'

type PurchaseLine = {
  id: string
  nombre: string
  codigo: string
  stockActual: number
  unidad: string
  ultimoPrecioCompra: number
  ultimaCompra?: string | null
  cantidad: number
  precioCompra: number
  precioVenta: number
  ivaPorcentaje: number
}

const PAYMENT_METHODS = [
  { value: 'credito', label: 'Crédito proveedor' },
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia / banco' },
] as const

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(value)

type PurchaseCartCardProps = {
  formaPago: string
  lineas: PurchaseLine[]
  subtotal: number
  iva: number
  total: number
  canWritePurchases: boolean
  loading: boolean
  saving: boolean
  ocrLoading: boolean
  hasProviderSelected: boolean
  setFormaPago: (value: (typeof PAYMENT_METHODS)[number]['value']) => void
  removeLine: (lineId: string) => void
  updateLine: (
    lineId: string,
    field: 'cantidad' | 'precioCompra' | 'precioVenta' | 'ivaPorcentaje',
    value: number,
  ) => void
  guardarCompra: () => void | Promise<void>
}

export function PurchaseCartCard({
  formaPago,
  lineas,
  subtotal,
  iva,
  total,
  canWritePurchases,
  loading,
  saving,
  ocrLoading,
  hasProviderSelected,
  setFormaPago,
  removeLine,
  updateLine,
  guardarCompra,
}: PurchaseCartCardProps) {
  return (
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
          <Select value={formaPago} onValueChange={(value) => setFormaPago(value as (typeof PAYMENT_METHODS)[number]['value'])}>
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
                      onChange={(event) => updateLine(linea.id, 'cantidad', Number(event.target.value) || 0)}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Precio compra</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={linea.precioCompra}
                      onChange={(event) => updateLine(linea.id, 'precioCompra', Number(event.target.value) || 0)}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Precio venta</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={linea.precioVenta}
                      onChange={(event) => updateLine(linea.id, 'precioVenta', Number(event.target.value) || 0)}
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
                      onChange={(event) => updateLine(linea.id, 'ivaPorcentaje', Number(event.target.value) || 0)}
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
          disabled={!canWritePurchases || loading || saving || ocrLoading || !hasProviderSelected || lineas.length === 0}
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
  )
}
