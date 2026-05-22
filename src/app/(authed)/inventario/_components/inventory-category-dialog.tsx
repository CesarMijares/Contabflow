'use client'

import type { Dispatch, SetStateAction } from 'react'
import { Pencil, RefreshCw, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Categoria, Producto } from '../_lib/inventory-catalogs'

type CategoryForm = {
  nombre: string
  descripcion: string
}

type InventoryCategoryDialogProps = {
  open: boolean
  categoriaEditando: Categoria | null
  categoryForm: CategoryForm
  categorias: Categoria[]
  productos: Producto[]
  guardandoCategoria: boolean
  setCategoryForm: Dispatch<SetStateAction<CategoryForm>>
  onClose: () => void
  onSave: () => void | Promise<void>
  onEdit: (categoria: Categoria) => void
  onAskDelete: (categoria: Categoria) => void
}

export function InventoryCategoryDialog({
  open,
  categoriaEditando,
  categoryForm,
  categorias,
  productos,
  guardandoCategoria,
  setCategoryForm,
  onClose,
  onSave,
  onEdit,
  onAskDelete,
}: InventoryCategoryDialogProps) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
      <div className="flex max-h-[calc(100vh-16px)] w-full max-w-md flex-col rounded-2xl bg-white shadow-xl sm:max-h-[90vh]">
        <div className="shrink-0 border-b border-gray-100 px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-gray-900">
              {categoriaEditando ? 'Editar categoría' : '+ Nueva categoría'}
            </h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Nombre <span className="text-red-500">*</span>
            </label>
            <input
              value={categoryForm.nombre}
              onChange={event => setCategoryForm(previous => ({ ...previous, nombre: event.target.value }))}
              placeholder="Ej. Bebidas, Insumos, Servicios"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Descripción
            </label>
            <textarea
              value={categoryForm.descripcion}
              onChange={event => setCategoryForm(previous => ({ ...previous, descripcion: event.target.value }))}
              placeholder="Descripción opcional"
              rows={4}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-gray-100 px-4 py-4 sm:px-6">
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button
              onClick={onSave}
              disabled={guardandoCategoria}
              className="w-full bg-blue-600 text-white hover:bg-blue-700 sm:w-auto sm:min-w-[140px]"
            >
              {guardandoCategoria
                ? <><RefreshCw className="mr-2 h-4 w-4 animate-spin" />Guardando...</>
                : categoriaEditando ? '✓ Actualizar categoría' : '✓ Guardar categoría'}
            </Button>
          </div>
        </div>

        <div className="shrink-0 border-t border-gray-100 px-4 py-4 sm:px-6">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Categorías existentes
          </h3>
          <div className="max-h-52 space-y-2 overflow-y-auto">
            {categorias.length === 0 ? (
              <p className="text-sm text-gray-500">No hay categorías registradas.</p>
            ) : (
              categorias.map(categoria => {
                const usos = productos.filter(producto => producto.categoria_id === categoria.id).length
                return (
                  <div key={categoria.id} className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-800">{categoria.nombre}</p>
                      <p className="text-xs text-gray-500">{usos} producto{usos !== 1 ? 's' : ''}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEdit(categoria)}
                        className="rounded-lg p-1.5 text-blue-600 hover:bg-blue-50"
                        title="Editar categoría"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAskDelete(categoria)}
                        className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"
                        title="Eliminar categoría"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
