'use client'

import Image from 'next/image'
import { RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ProductImageThumbnail } from '@/components/product-image-thumbnail'
import {
  CODIGOS_ICE,
  MAX_PRODUCT_IMAGE_SIZE_MB,
  TARIFAS_IVA,
  UNIT_OPTIONS,
  type Categoria,
  type PresentacionForm,
  type Producto,
  type Proveedor,
} from '../_lib/inventory-catalogs'

type ProductForm = {
  codigo_principal: string
  codigo_auxiliar: string
  codigo_barras: string
  nombre: string
  tipo: string
  categoria_id: string
  proveedor_principal_id: string
  proveedores: string[]
  presentaciones: PresentacionForm[]
  image_pathname: string
  image_name: string
  unidad_medida: string
  cantidad: number
  stock_minimo: number | string
  precio_unitario: number
  info_adicional: string
  tarifa_iva: string
  aplica_iva_turismo: boolean
  aplica_ice: boolean
  codigo_ice: string
}

type InventoryProductDialogProps = {
  open: boolean
  editando: Producto | null
  form: ProductForm
  categorias: Categoria[]
  proveedores: Proveedor[]
  companyId?: string | null
  kardexActivo?: boolean
  productImagePreview: string | null
  productImageFile: File | null
  iceSearch: string
  iceFiltered: typeof CODIGOS_ICE
  guardando: boolean
  f: (key: string, value: string | number | boolean | string[] | PresentacionForm[]) => void
  getProductImageToken: () => Promise<string>
  seleccionarImagenProducto: (file: File | null) => void
  abrirNuevaCategoria: () => void
  setIceSearch: (value: string) => void
  onClose: () => void
  onSave: () => void | Promise<void>
}

export function InventoryProductDialog({
  open,
  editando,
  form,
  categorias,
  proveedores,
  companyId,
  kardexActivo = false,
  productImagePreview,
  productImageFile,
  iceSearch,
  iceFiltered,
  guardando,
  f,
  getProductImageToken,
  seleccionarImagenProducto,
  abrirNuevaCategoria,
  setIceSearch,
  onClose,
  onSave,
}: InventoryProductDialogProps) {
  if (!open) return null

  const esServicio = form.tipo === 'servicio'
  const conExistencia = Boolean(editando && Number(editando.cantidad) > 0)
  const otrosProveedores = form.proveedores.filter(id => id !== form.proveedor_principal_id)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
      <div className="flex max-h-[calc(100vh-16px)] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl sm:max-h-[90vh]">
        <div className="shrink-0 border-b border-gray-100 px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-gray-900">
              {editando ? '✏️ Editar producto' : '+ Nuevo producto'}
            </h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Código principal <span className="text-red-500">*</span>
              </label>
              <input
                value={form.codigo_principal}
                maxLength={25}
                autoFocus
                onChange={event => f('codigo_principal', event.target.value)}
                placeholder="MÁX. 25 CARACTERES"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono uppercase outline-none placeholder:normal-case placeholder:text-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Código auxiliar
              </label>
              <input
                value={form.codigo_auxiliar}
                maxLength={25}
                onChange={event => f('codigo_auxiliar', event.target.value)}
                placeholder="MÁX. 25 CARACTERES"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono uppercase outline-none placeholder:normal-case placeholder:text-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          {!esServicio && (
            <div>
              <label htmlFor="producto-barras" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Código de barras
              </label>
              <input
                id="producto-barras"
                value={form.codigo_barras}
                maxLength={60}
                autoComplete="off"
                onChange={event => f('codigo_barras', event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
                placeholder="Haz clic aquí y pasa el lector"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none placeholder:text-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
              <p className="mt-1 text-xs text-gray-500">
                El de la unidad. La caja o el paquete llevan el suyo más abajo, en Presentaciones.
              </p>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Nombre <span className="text-red-500">*</span>
            </label>
            <input
              value={form.nombre}
              onChange={event => f('nombre', event.target.value)}
              placeholder="Nombre del producto o servicio"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="producto-tipo" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Tipo <span className="text-red-500">*</span>
            </label>
            <select
              id="producto-tipo"
              value={form.tipo}
              disabled={conExistencia && !esServicio}
              onChange={event => f('tipo', event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:bg-gray-100"
            >
              <option value="producto">Producto (lleva existencia)</option>
              <option value="servicio">Servicio (sin existencia)</option>
            </select>
            <p className="mt-1 text-xs text-gray-500">
              {esServicio
                ? 'Se factura sin controlar existencia y su venta va a Prestación de servicios.'
                : conExistencia
                  ? 'Ya tiene existencia: el tipo y la unidad base no se pueden cambiar.'
                  : 'Se controla su existencia al comprar y vender.'}
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 p-3">
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Foto del producto
            </label>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {productImagePreview ? (
                <Image
                  src={productImagePreview}
                  alt="Vista previa del producto"
                  width={80}
                  height={80}
                  unoptimized
                  className="h-20 w-20 rounded-lg border object-cover shadow-sm"
                />
              ) : (
                <ProductImageThumbnail
                  companyId={companyId}
                  pathname={form.image_pathname || null}
                  alt={form.nombre || 'Producto'}
                  getToken={getProductImageToken}
                  className="h-20 w-20 rounded-lg"
                  placeholderClassName="h-20 w-20 rounded-lg"
                />
              )}
              <div className="min-w-0 flex-1">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={event => {
                    seleccionarImagenProducto(event.target.files?.[0] || null)
                    event.currentTarget.value = ''
                  }}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white hover:file:bg-blue-700"
                />
                <p className="mt-1 text-xs text-gray-500">
                  PNG, JPG o WebP. Máximo {MAX_PRODUCT_IMAGE_SIZE_MB} MB. Se usará como miniatura en Inventario y POS.
                </p>
                {(productImageFile || form.image_name) && (
                  <p className="mt-1 truncate text-xs font-medium text-gray-600">
                    {productImageFile?.name || form.image_name}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <label className="block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Categoría <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={abrirNuevaCategoria}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                + Nueva categoría
              </button>
            </div>
            <select
              value={form.categoria_id}
              onChange={event => f('categoria_id', event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Seleccione</option>
              {categorias.map(categoria => <option key={categoria.id} value={categoria.id}>{categoria.nombre}</option>)}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Proveedor principal
            </label>
            <select
              value={form.proveedor_principal_id}
              onChange={event => f('proveedor_principal_id', event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Sin proveedor asociado</option>
              {proveedores.map(proveedor => (
                <option key={proveedor.id} value={proveedor.id}>
                  {proveedor.nombre}{proveedor.ruc ? ` - ${proveedor.ruc}` : ''}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-500">
              Esta relación permite encontrar a qué proveedor pedir este producto.
            </p>
            {otrosProveedores.length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-semibold text-gray-600">También lo compras a:</p>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {otrosProveedores.map(id => {
                    const nombre = proveedores.find(proveedor => proveedor.id === id)?.nombre || 'Proveedor'
                    return (
                      <li key={id} className="flex items-center gap-1 rounded-full bg-gray-100 py-0.5 pl-2.5 pr-1 text-xs text-gray-700">
                        {nombre}
                        <button
                          type="button"
                          aria-label={`Quitar a ${nombre}`}
                          onClick={() => f('proveedores', form.proveedores.filter(x => x !== id))}
                          className="rounded-full p-1 text-gray-500 hover:bg-gray-200"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Unidad de medida base <span className="text-red-500">*</span>
            </label>
            <select
              value={form.unidad_medida}
              disabled={conExistencia && !esServicio}
              onChange={event => f('unidad_medida', event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              {UNIT_OPTIONS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
            </select>
            <p className="mt-1 text-xs text-gray-500">
              El precio unitario del producto se interpretará en esta unidad.
            </p>
          </div>

          {!esServicio && (
            <>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Cantidad en inventario
            </label>
            <input
              type="number"
              min="0"
              step="0.0001"
              value={kardexActivo && !editando ? 0 : form.cantidad}
              onChange={event => f('cantidad', event.target.value)}
              readOnly={kardexActivo}
              placeholder="0"
              className={`w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 ${kardexActivo ? 'bg-gray-100 text-gray-600' : ''}`}
            />
            {kardexActivo ? (
              <p className="mt-1 text-xs text-gray-500">
                Con el Kardex activo la existencia cambia con compras, ventas y ajustes.{' '}
                <a href="/inventario/kardex?tab=ajuste" className="font-semibold text-blue-600 underline">Ajustar existencia</a>
              </p>
            ) : (
              <p className="mt-1 text-xs text-gray-500">
                Stock disponible medido en la unidad base seleccionada.
              </p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Stock mínimo
            </label>
            <input
              type="number"
              min="0"
              step="0.0001"
              value={form.stock_minimo}
              onChange={event => f('stock_minimo', event.target.value)}
              placeholder="Sin mínimo"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
            <p className="mt-1 text-xs text-gray-500">Opcional. El Kardex avisa cuando la existencia baja de este número.</p>
          </div>
            </>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              {esServicio ? 'Precio unitario' : `Precio por ${form.unidad_medida}`} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-400">$</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.precio_unitario}
                onChange={event => f('precio_unitario', event.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-gray-300 py-2 pl-7 pr-3 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          {!esServicio && (
            <div className="rounded-xl border border-gray-200 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">Presentaciones</p>
              <p className="mt-1 text-xs text-gray-500">
                Cómo lo compras y lo vendes: saco, caja, funda. El Kardex siempre cuenta en {form.unidad_medida}.
              </p>
              {form.presentaciones.map((pres, index) => {
                const cambiar = (cambio: Partial<PresentacionForm>) =>
                  f('presentaciones', form.presentaciones.map((x, i) => (i === index ? { ...x, ...cambio } : x)))
                const campo = 'mt-1 w-full rounded-lg border border-gray-300 px-2 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:bg-gray-100'
                return (
                  <div key={pres.id || `nueva-${index}`} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                    <label className="col-span-2 text-xs text-gray-600 sm:col-span-1">
                      Nombre
                      <input value={pres.nombre} maxLength={40} placeholder="Saco de 25 kg" onChange={event => cambiar({ nombre: event.target.value })} className={campo} />
                    </label>
                    <label className="text-xs text-gray-600">
                      Contiene
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={pres.factor}
                        disabled={Boolean(pres.id)}
                        title={pres.id ? 'Para cambiarlo, quítala y crea otra' : undefined}
                        placeholder="25"
                        onChange={event => cambiar({ factor: event.target.value })}
                        className={campo}
                      />
                    </label>
                    <label className="text-xs text-gray-600">
                      Precio venta
                      <input type="number" min="0" step="0.01" value={pres.precio} placeholder="0.00" onChange={event => cambiar({ precio: event.target.value })} className={campo} />
                    </label>
                    <label className="order-last col-span-2 text-xs text-gray-600 sm:col-span-4">
                      Código de barras
                      <input
                        value={pres.codigo_barras ?? ''}
                        maxLength={60}
                        autoComplete="off"
                        placeholder="Opcional: pasa el lector"
                        onChange={event => cambiar({ codigo_barras: event.target.value })}
                        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
                        className={`${campo} font-mono`}
                      />
                    </label>
                    <button
                      type="button"
                      aria-label={`Quitar ${pres.nombre || 'presentación'}`}
                      onClick={() => f('presentaciones', form.presentaciones.filter((_, i) => i !== index))}
                      className="self-end rounded-lg p-2.5 text-gray-500 hover:bg-gray-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )
              })}
              <button
                type="button"
                onClick={() => f('presentaciones', [...form.presentaciones, { id: '', nombre: '', factor: '', precio: '' }])}
                className="mt-3 text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                + Agregar presentación
              </button>
              <p className="mt-2 text-xs text-gray-500">
                Lo que contiene no se edita después de guardar: quítala y crea otra. Los documentos anteriores no cambian.
              </p>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Información adicional
            </label>
            <input
              value={form.info_adicional}
              onChange={event => f('info_adicional', event.target.value)}
              placeholder="Descripción adicional opcional"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Tarifa IVA <span className="text-red-500">*</span>
            </label>
            <select
              value={form.tarifa_iva}
              onChange={event => f('tarifa_iva', event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Seleccione</option>
              {TARIFAS_IVA.map(tarifa => <option key={tarifa.v} value={tarifa.v}>{tarifa.l}</option>)}
            </select>
          </div>

          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 p-3 transition-colors hover:bg-gray-50">
            <input
              type="checkbox"
              checked={form.aplica_iva_turismo}
              onChange={event => f('aplica_iva_turismo', event.target.checked)}
              className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm font-medium text-gray-700">Aplica tarifa IVA turismo</span>
          </label>

          <div className="overflow-hidden rounded-xl border border-gray-200">
            <label className="flex cursor-pointer items-center gap-3 p-3 transition-colors hover:bg-gray-50">
              <input
                type="checkbox"
                checked={form.aplica_ice}
                onChange={event => f('aplica_ice', event.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm font-medium text-gray-700">Aplica ICE</span>
            </label>

            {form.aplica_ice && (
              <div className="space-y-2 border-t border-gray-200 p-3">
                <label className="block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Código y descripción ICE
                </label>
                <input
                  value={iceSearch}
                  onChange={event => setIceSearch(event.target.value)}
                  placeholder="Buscar código ICE..."
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
                <select
                  value={form.codigo_ice}
                  onChange={event => f('codigo_ice', event.target.value)}
                  size={5}
                  className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
                >
                  {iceFiltered.map(codigo => (
                    <option key={codigo.v} value={codigo.v}>{codigo.l}</option>
                  ))}
                </select>
                {form.codigo_ice && (
                  <p className="text-xs font-medium text-blue-600">
                    Seleccionado: {CODIGOS_ICE.find(codigo => codigo.v === form.codigo_ice)?.l}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-gray-100 px-4 py-4 sm:px-6">
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button
              onClick={onSave}
              disabled={guardando}
              className="w-full bg-blue-600 text-white hover:bg-blue-700 sm:w-auto sm:min-w-[120px]"
            >
              {guardando
                ? <><RefreshCw className="mr-2 h-4 w-4 animate-spin" />Guardando...</>
                : editando ? '✓ Actualizar' : '✓ Guardar'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
