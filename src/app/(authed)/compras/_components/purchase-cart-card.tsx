'use client'

import { useState } from 'react'
import { FileCheck2, Loader2, Plus, Trash2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { CostCenterSelect, type useCostCenter } from '@/components/cost-center-select'
import { PresentationSelect } from '@/components/presentation-select'
import { type Presentacion } from '@/lib/presentations'

type PurchaseLine = {
  id: string
  productId?: string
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
  isNewProduct?: boolean
  presentacionId?: string
  unidadBase?: string
  presentaciones?: Presentacion[]
}

const PAYMENT_METHODS = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia / banco' },
  { value: 'credito', label: 'Crédito proveedor' },
] as const

const DEFAULT_ECUADOR_BANKS = [
  'Banco Pichincha',
  'Banco Guayaquil',
  'Banco del Pacífico',
  'Banco Internacional',
  'Produbanco',
  'Banco Bolivariano',
  'Banco del Austro',
  'Banco Solidario',
  'Banco General Rumiñahui',
  'Banco de Loja',
  'Cooperativa JEP',
  'Cooperativa 29 de Octubre',
]

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(value)

type PurchaseCartCardProps = {
  formaPago: string
  bancoPago: string
  referenciaPago: string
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
  setBancoPago: (value: string) => void
  setReferenciaPago: (value: string) => void
  removeLine: (lineId: string) => void
  updateLine: (
    lineId: string,
    field: 'cantidad' | 'precioCompra' | 'precioVenta' | 'ivaPorcentaje' | 'presentacionId',
    value: number | string,
  ) => void
  guardarCompra: () => void | Promise<void>
  /** Ítem 65: compra de mercadería (inventario) o de gasto (cuenta de gasto con centro de costo). */
  gasto?: {
    tipo: 'mercaderia' | 'gasto' | 'activo'
    setTipo: (value: 'mercaderia' | 'gasto' | 'activo') => void
    expenseAccountId: string
    setExpenseAccountId: (value: string) => void
    expenseAccounts: Array<{ id: string; code: string; name: string }>
    costCenter: ReturnType<typeof useCostCenter>
    addConcept: (nombre: string) => void
    /** Compra de activo fijo (H-23). */
    activo: {
      accountId: string
      setAccountId: (value: string) => void
      accounts: Array<{ id: string; code: string; name: string }>
      registrar: boolean
      setRegistrar: (value: boolean) => void
      vidaAnios: string
      setVidaAnios: (value: string) => void
    }
  }
}

export function PurchaseCartCard({
  formaPago,
  bancoPago,
  referenciaPago,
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
  setBancoPago,
  setReferenciaPago,
  removeLine,
  updateLine,
  guardarCompra,
  gasto,
}: PurchaseCartCardProps) {
  const esActivo = gasto?.tipo === 'activo'
  // Gasto y activo fijo comparten los conceptos: no llevan producto ni stock.
  const esGasto = gasto?.tipo === 'gasto' || esActivo
  const vidaMeses = Math.round(Number(gasto?.activo.vidaAnios) * 12)
  const [concepto, setConcepto] = useState('')
  const [banks, setBanks] = useState(DEFAULT_ECUADOR_BANKS)
  const [bankDialogOpen, setBankDialogOpen] = useState(false)
  const [newBankName, setNewBankName] = useState('')

  const addBank = () => {
    const bankName = newBankName.trim()
    if (!bankName) return
    setBanks((current) => Array.from(new Set([...current, bankName])).sort((a, b) => a.localeCompare(b)))
    setBancoPago(bankName)
    setNewBankName('')
    setBankDialogOpen(false)
  }

  return (
    <Card className="overflow-hidden border-blue-100">
      <CardHeader className="border-b border-blue-100 bg-blue-50/70">
        <CardTitle>Detalle de compra</CardTitle>
        <CardDescription>
          Registra nuevo costo y precio de venta por producto.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pt-6">
        <Alert className="border-blue-200 bg-blue-50 p-4 text-blue-900">
          <FileCheck2 className="h-4 w-4 text-blue-700" />
          <AlertTitle>Contabilidad automática</AlertTitle>
          <AlertDescription>
            Al registrar la compra se genera el asiento en Libro Diario: inventario, gasto o activo al debe, IVA en compras al debe y la forma de pago al haber.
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

        {formaPago === 'transferencia' && (
          <div className="grid gap-3 rounded-md border bg-slate-50/60 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div className="space-y-2">
              <Label>Banco</Label>
              <Select value={bancoPago} onValueChange={setBancoPago}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar banco..." />
                </SelectTrigger>
                <SelectContent>
                  {banks.map((bank) => (
                    <SelectItem key={bank} value={bank}>
                      {bank}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Nro. referencia</Label>
              <Input
                value={referenciaPago}
                onChange={(event) => setReferenciaPago(event.target.value)}
                placeholder="Comprobante o transacción"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              className="rounded-[3px]"
              onClick={() => setBankDialogOpen(true)}
            >
              <Plus className="mr-2 h-4 w-4" />
              Banco
            </Button>
          </div>
        )}

        {gasto ? (
          <div className="space-y-3 rounded-[5px] border p-3">
            <div>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Tipo de compra</span>
              <div className="inline-flex flex-wrap overflow-hidden rounded-md border text-sm" role="radiogroup" aria-label="Tipo de compra">
                {(
                  [
                    ['mercaderia', 'Mercadería → Inventario'],
                    ['gasto', 'Gasto o servicio'],
                    ['activo', 'Activo fijo'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={gasto.tipo === value}
                    onClick={() => gasto.setTipo(value)}
                    className={`px-3 py-2 ${gasto.tipo === value ? 'bg-[#1e61f0] font-semibold text-white' : 'hover:bg-muted'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {esGasto ? (
              <>
                {esActivo ? (
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium">Cuenta del activo</span>
                        <select
                          className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                          value={gasto.activo.accountId}
                          onChange={(event) => gasto.activo.setAccountId(event.target.value)}
                        >
                          <option value="">Elige la cuenta</option>
                          {gasto.activo.accounts.map((cuenta) => (
                            <option key={cuenta.id} value={cuenta.id}>
                              {cuenta.code} {cuenta.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm">
                        <span className="mb-1 block font-medium">Vida útil (años)</span>
                        <Input
                          type="number"
                          min="1"
                          step="1"
                          disabled={!gasto.activo.registrar}
                          value={gasto.activo.vidaAnios}
                          onChange={(event) => gasto.activo.setVidaAnios(event.target.value)}
                        />
                      </label>
                    </div>
                    <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary"
                        checked={gasto.activo.registrar}
                        onChange={(event) => gasto.activo.setRegistrar(event.target.checked)}
                      />
                      Agregarlo también a Activos fijos
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {!gasto.activo.registrar
                        ? 'Podrás agregarlo después desde Activos fijos.'
                        : vidaMeses > 0 && subtotal > 0
                          ? `Depreciación: ${formatCurrency(subtotal / vidaMeses)} al mes durante ${vidaMeses} meses.`
                          : 'Con el valor y la vida útil verás aquí la depreciación mensual.'}
                    </p>
                  </div>
                ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="mb-1 block font-medium">Cuenta de gasto</span>
                    <select
                      aria-label="Cuenta de gasto"
                      className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                      value={gasto.expenseAccountId}
                      onChange={(event) => gasto.setExpenseAccountId(event.target.value)}
                    >
                      <option value="">Elige la cuenta</option>
                      {gasto.expenseAccounts.map((cuenta) => (
                        <option key={cuenta.id} value={cuenta.id}>
                          {cuenta.code} {cuenta.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <CostCenterSelect state={gasto.costCenter} />
                </div>
                )}
                <div className="flex gap-2">
                  <Input
                    aria-label={esActivo ? 'Qué compraste' : 'Concepto del gasto'}
                    placeholder={esActivo ? 'Qué compraste (laptop, camioneta…)' : 'Concepto (arriendo, honorarios, luz…)'}
                    value={concepto}
                    onChange={(event) => setConcepto(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && concepto.trim()) {
                        gasto.addConcept(concepto.trim())
                        setConcepto('')
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-[3px]"
                    disabled={!concepto.trim()}
                    onClick={() => {
                      gasto.addConcept(concepto.trim())
                      setConcepto('')
                    }}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    {esActivo ? 'Agregar' : 'Concepto'}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {esActivo ? 'Va a la cuenta del activo. No es un gasto ni entra al inventario.' : 'Va a la cuenta de gasto con su centro de costo. No crea productos ni mueve stock.'}
                </p>
              </>
            ) : null}
          </div>
        ) : null}

        {lineas.length === 0 ? (
          <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
            {esActivo ? 'Escribe qué compraste y agrégalo.' : esGasto ? 'Agrega los conceptos de la factura del proveedor.' : 'Agrega productos del proveedor para registrar la compra.'}
          </div>
        ) : (
          <div className="space-y-3">
            {lineas.map((linea) => (
              <div key={linea.id} className="rounded-[5px] border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{linea.nombre}</p>
                    {linea.isNewProduct && !esGasto && (
                      <Badge variant="outline" className="mt-1 border-blue-200 bg-blue-50 text-blue-800">
                        Nuevo en inventario
                      </Badge>
                    )}
                    {esGasto ? null : (
                      <>
                        <p className="text-xs text-muted-foreground">
                          {linea.codigo || 'Sin código'} | stock actual {linea.stockActual.toLocaleString('es-EC')} {linea.unidadBase || linea.unidad}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Último costo: {formatCurrency(linea.ultimoPrecioCompra)} | Última compra: {linea.ultimaCompra || 'sin registro'}
                        </p>
                        <PresentationSelect
                          product={{ unidad_medida: linea.unidadBase, presentaciones: linea.presentaciones }}
                          value={linea.presentacionId ?? ''}
                          quantity={linea.cantidad}
                          onChange={(presentacionId) => updateLine(linea.id, 'presentacionId', presentacionId)}
                        />
                      </>
                    )}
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
                    <span className="text-xs font-medium text-muted-foreground">{esGasto ? 'Valor unitario' : 'Precio compra'}</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={linea.precioCompra}
                      onChange={(event) => updateLine(linea.id, 'precioCompra', Number(event.target.value) || 0)}
                    />
                  </label>
                  {esGasto ? null : (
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
                  )}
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
      <CardFooter className="flex-col gap-4 border-t bg-slate-50/40 pt-4">
        <div className="w-full space-y-2 rounded-md bg-background p-3">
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
          disabled={
            !canWritePurchases ||
            loading ||
            saving ||
            ocrLoading ||
            !hasProviderSelected ||
            lineas.length === 0 ||
            (gasto?.tipo === 'gasto' && !gasto.expenseAccountId) ||
            (esActivo && (!gasto?.activo.accountId || (gasto.activo.registrar && !(vidaMeses > 0))))
          }
        >
          {saving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <FileCheck2 className="mr-2 h-4 w-4" />
          )}
          Registrar compra
        </Button>
      </CardFooter>

      <Dialog open={bankDialogOpen} onOpenChange={setBankDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Agregar banco</DialogTitle>
            <DialogDescription>
              Registra un banco o cooperativa que no esté en la lista.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Nombre del banco</Label>
            <Input
              value={newBankName}
              onChange={(event) => setNewBankName(event.target.value)}
              placeholder="Ej. Banco Amazonas"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBankDialogOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={addBank} disabled={!newBankName.trim()}>
              Agregar banco
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
