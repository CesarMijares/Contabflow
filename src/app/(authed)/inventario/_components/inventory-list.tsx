import type { Dispatch, SetStateAction } from 'react'
import { Package, Pencil, Search, Trash2, X } from 'lucide-react'
import { ProductImageThumbnail } from '@/components/product-image-thumbnail'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Categoria, Producto, Proveedor } from '../_lib/inventory-catalogs'

type InventoryListProps = {
  categorias: Categoria[]
  proveedores: Proveedor[]
  loading: boolean
  busqCodigo: string
  setBusqCodigo: (value: string) => void
  busqNombre: string
  setBusqNombre: (value: string) => void
  busqCategoria: string
  setBusqCategoria: (value: string) => void
  busqProveedor: string
  setBusqProveedor: (value: string) => void
  busqActiva: boolean
  buscar: () => void
  limpiar: () => void
  listaLength: number
  paginated: Producto[]
  companyId?: string | null
  getProductImageToken: () => Promise<string>
  abrirEditar: (producto: Producto) => void
  setElimTarget: (producto: Producto | null) => void
  setConfirmElim: (value: 'uno' | 'todos' | null) => void
  page: number
  totalPages: number
  setPage: Dispatch<SetStateAction<number>>
}

export function InventoryList({
  categorias,
  proveedores,
  loading,
  busqCodigo,
  setBusqCodigo,
  busqNombre,
  setBusqNombre,
  busqCategoria,
  setBusqCategoria,
  busqProveedor,
  setBusqProveedor,
  busqActiva,
  buscar,
  limpiar,
  listaLength,
  paginated,
  companyId,
  getProductImageToken,
  abrirEditar,
  setElimTarget,
  setConfirmElim,
  page,
  totalPages,
  setPage,
}: InventoryListProps) {
  return (
    <>
      <div className="mb-5 rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500">Código</label>
            <input value={busqCodigo} onChange={e => setBusqCodigo(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && buscar()}
              placeholder="Buscar por código..."
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500">Nombre</label>
            <input value={busqNombre} onChange={e => setBusqNombre(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && buscar()}
              placeholder="Buscar por nombre..."
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500">Categoría</label>
            <select
              value={busqCategoria}
              onChange={e => setBusqCategoria(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              <option value="todas">Todas las categorías</option>
              {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500">Proveedor</label>
            <select
              value={busqProveedor}
              onChange={e => setBusqProveedor(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              <option value="todos">Todos los proveedores</option>
              {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          {busqActiva && (
            <Button variant="outline" size="sm" onClick={limpiar} className="gap-2">
              <X className="h-4 w-4" />Limpiar
            </Button>
          )}
          <Button size="sm" onClick={buscar} className="gap-2 bg-blue-600 text-white hover:bg-blue-700">
            <Search className="h-4 w-4" />Buscar
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-blue-600 text-white">
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Foto</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Categoría</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Código principal</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Código auxiliar</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Nombre</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Proveedor</th>
                <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide">Unidad</th>
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">Cantidad</th>
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">Precio</th>
                <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide">IVA</th>
                <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i}>{[...Array(11)].map((_, j) => (
                    <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full" /></td>
                  ))}</tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center">
                    <Package className="mx-auto mb-3 h-10 w-10 text-gray-300" />
                    <p className="text-sm font-medium text-gray-500">
                      {busqActiva ? 'No se encontraron resultados' : 'No hay productos registrados'}
                    </p>
                  </td>
                </tr>
              ) : (
                paginated.map(p => (
                  <tr key={p.id} className="transition-colors hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <ProductImageThumbnail
                        companyId={companyId}
                        pathname={p.image_pathname}
                        alt={p.nombre}
                        getToken={getProductImageToken}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {p.categoria_nombre || 'Sin categoría'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-700">{p.codigo_principal}</td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-500">{p.codigo_auxiliar || '—'}</td>
                    <td className="max-w-xs px-4 py-3 font-medium text-gray-900">
                      <div className="truncate">{p.nombre}</div>
                      {p.info_adicional && <div className="truncate text-xs text-gray-400">{p.info_adicional}</div>}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-xs text-gray-600">
                      {(p.proveedor_nombres || []).length > 0 ? (
                        <div className="space-y-1">
                          {(p.proveedor_nombres || []).map((nombre, index) => (
                            <div key={`${p.id}-${nombre}-${index}`} className="truncate">
                              {nombre}
                              {p.proveedor_rucs?.[index] && (
                                <span className="ml-1 font-mono text-gray-400">({p.proveedor_rucs[index]})</span>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-gray-400">Sin proveedor</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">
                        {p.unidad_medida || 'unidad'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-gray-900">
                      {p.tipo === 'servicio' ? 'Servicio' : <>{Number(p.cantidad ?? 0).toLocaleString('es-EC', { maximumFractionDigits: 4 })}{Number((p as any).enRutaHoy ?? 0) > 0 ? <span className="block text-xs text-emerald-600">+{Number((p as any).enRutaHoy).toLocaleString('es-EC')} en ruta hoy</span> : null}</>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-gray-900">
                      $ {Number(p.precio_unitario).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                        {p.tarifa_iva}%
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-2">
                        <button onClick={() => abrirEditar(p)}
                          className="rounded-lg p-1.5 text-blue-600 transition-colors hover:bg-blue-50">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button onClick={() => { setElimTarget(p); setConfirmElim('uno') }}
                          className="rounded-lg p-1.5 text-red-500 transition-colors hover:bg-red-50">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {!loading && listaLength > 0 && (
          <div className="flex items-center justify-between border-t border-gray-100 bg-blue-600 px-4 py-2.5">
            <span className="text-xs font-medium text-white">{listaLength} resultado{listaLength !== 1 ? 's' : ''}</span>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(1)} disabled={page === 1}
                className="rounded p-1 text-white hover:bg-blue-500 disabled:opacity-40">⏮</button>
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                className="rounded p-1 text-white hover:bg-blue-500 disabled:opacity-40">◀</button>
              <span className="px-3 text-xs font-medium text-white">{page} de {totalPages}</span>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                className="rounded p-1 text-white hover:bg-blue-500 disabled:opacity-40">▶</button>
              <button onClick={() => setPage(totalPages)} disabled={page === totalPages}
                className="rounded p-1 text-white hover:bg-blue-500 disabled:opacity-40">⏭</button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
