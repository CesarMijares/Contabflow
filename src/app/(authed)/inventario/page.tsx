'use client'
// src/app/(authed)/inventario/page.tsx

import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '@/contexts/auth-context'
import { useFirebase, useMemoFirebase } from '@/firebase'
import {
  collection, doc, getDocs, addDoc, updateDoc,
  deleteDoc, writeBatch, query, orderBy,
} from 'firebase/firestore'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Plus, Search, Trash2, Download, Pencil,
  Package, AlertCircle, CheckCircle2, X, RefreshCw,
} from 'lucide-react'

// ─── Tipos ───────────────────────────────────────────────────────
type Producto = {
  id:               string
  codigo_principal: string
  codigo_auxiliar?: string
  nombre:           string
  valor:            number
  created_at:       string
  updated_at?:      string
}

const DEFAULT_FORM = {
  codigo_principal: '',
  codigo_auxiliar:  '',
  nombre:           '',
  valor:            0,
}

const PER_PAGE = 10

// ─── Componente ──────────────────────────────────────────────────
export default function ProductosServiciosPage() {
  const { userProfile }    = useAuth()
  const { firestore }      = useFirebase() as any
  const companyId          = userProfile?.activeCompanyId

  const [productos, setProductos]     = useState<Producto[]>([])
  const [loading, setLoading]         = useState(true)
  const [modal, setModal]             = useState(false)
  const [editando, setEditando]       = useState<Producto | null>(null)
  const [guardando, setGuardando]     = useState(false)
  const [confirmElim, setConfirmElim] = useState<'uno' | 'todos' | null>(null)
  const [elimTarget, setElimTarget]   = useState<Producto | null>(null)
  const [form, setForm]               = useState({ ...DEFAULT_FORM })
  const [busqCodigo, setBusqCodigo]   = useState('')
  const [busqNombre, setBusqNombre]   = useState('')
  const [busqActiva, setBusqActiva]   = useState(false)
  const [page, setPage]               = useState(1)
  const [msg, setMsg]                 = useState<{ t: string; ok: boolean } | null>(null)

  // ── Cargar productos ──
  const cargar = useCallback(async () => {
    if (!firestore || !companyId) return
    setLoading(true)
    try {
      const snap = await getDocs(
        query(collection(firestore, 'companies', companyId, 'productos'), orderBy('created_at', 'desc'))
      )
      setProductos(snap.docs.map(d => ({ id: d.id, ...d.data() } as Producto)))
    } finally { setLoading(false) }
  }, [firestore, companyId])

  useEffect(() => { cargar() }, [cargar])

  function flash(t: string, ok = true) {
    setMsg({ t, ok }); setTimeout(() => setMsg(null), 4000)
  }

  // ── Filtrar ──
  const lista = busqActiva
    ? productos.filter(p =>
        (!busqCodigo || p.codigo_principal.toLowerCase().includes(busqCodigo.toLowerCase())) &&
        (!busqNombre  || p.nombre.toLowerCase().includes(busqNombre.toLowerCase()))
      )
    : productos

  const totalPages = Math.max(1, Math.ceil(lista.length / PER_PAGE))
  const paginated  = lista.slice((page - 1) * PER_PAGE, page * PER_PAGE)

  function buscar() { setBusqActiva(true); setPage(1) }
  function limpiar() { setBusqCodigo(''); setBusqNombre(''); setBusqActiva(false); setPage(1) }

  // ── Modal ──
  function abrirNuevo() {
    setEditando(null); setForm({ ...DEFAULT_FORM }); setModal(true)
  }
  function abrirEditar(p: Producto) {
    setEditando(p)
    setForm({
      codigo_principal: p.codigo_principal,
      codigo_auxiliar:  p.codigo_auxiliar || '',
      nombre:           p.nombre,
      valor:            p.valor,
    })
    setModal(true)
  }

  // ── Guardar ──
  async function guardar() {
    if (!form.codigo_principal.trim()) { flash('El código principal es requerido', false); return }
    if (!form.nombre.trim())           { flash('El nombre es requerido', false); return }
    if (!firestore || !companyId) return
    setGuardando(true)
    try {
      const data = {
        codigo_principal: form.codigo_principal.trim().toUpperCase(),
        codigo_auxiliar:  form.codigo_auxiliar.trim() || null,
        nombre:           form.nombre.trim(),
        valor:            Number(form.valor) || 0,
        updated_at:       new Date().toISOString(),
      }
      if (editando) {
        await updateDoc(doc(firestore, 'companies', companyId, 'productos', editando.id), data)
        flash('Producto actualizado ✓')
      } else {
        await addDoc(collection(firestore, 'companies', companyId, 'productos'), {
          ...data, created_at: new Date().toISOString(),
        })
        flash('Producto creado ✓')
      }
      setModal(false); cargar()
    } catch { flash('Error al guardar', false) }
    finally { setGuardando(false) }
  }

  // ── Eliminar uno ──
  async function eliminarUno(p: Producto) {
    if (!firestore || !companyId) return
    try {
      await deleteDoc(doc(firestore, 'companies', companyId, 'productos', p.id))
      flash('Producto eliminado')
      setConfirmElim(null); setElimTarget(null); cargar()
    } catch { flash('Error al eliminar', false) }
  }

  // ── Eliminar todos ──
  async function eliminarTodos() {
    if (!firestore || !companyId) return
    try {
      const batch = writeBatch(firestore)
      productos.forEach(p =>
        batch.delete(doc(firestore, 'companies', companyId, 'productos', p.id))
      )
      await batch.commit()
      flash('Todos los productos eliminados')
      setConfirmElim(null); cargar()
    } catch { flash('Error al eliminar', false) }
  }

  // ── Descargar reporte CSV ──
  function descargarCSV() {
    const header = 'Código Principal,Código Auxiliar,Nombre,Valor'
    const rows   = productos.map(p =>
      `${p.codigo_principal},${p.codigo_auxiliar || ''},${p.nombre},${p.valor}`
    )
    const csv  = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a'); a.href = url
    a.download = `productos_${new Date().toISOString().split('T')[0]}.csv`
    a.click(); URL.revokeObjectURL(url)
  }

  return (
    <div className="p-6">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-3">
            <Package className="h-7 w-7 text-blue-600" />
            Productos y servicios
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {productos.length} productos registrados
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={descargarCSV} className="gap-2">
            <Download className="h-4 w-4" />
            Descargar reporte
          </Button>
          <Button variant="destructive" size="sm"
            onClick={() => setConfirmElim('todos')}
            disabled={productos.length === 0}
            className="gap-2">
            <Trash2 className="h-4 w-4" />
            Eliminar todos
          </Button>
          <Button size="sm" onClick={abrirNuevo}
            className="gap-2 bg-blue-600 hover:bg-blue-700 text-white">
            <Plus className="h-4 w-4" />
            Nuevo
          </Button>
        </div>
      </div>

      {/* Toast */}
      {msg && (
        <div className={`mb-5 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
          msg.ok
            ? 'border-green-200 bg-green-50 text-green-700'
            : 'border-red-200 bg-red-50 text-red-700'
        }`}>
          {msg.ok
            ? <CheckCircle2 className="h-4 w-4 shrink-0" />
            : <AlertCircle className="h-4 w-4 shrink-0" />}
          {msg.t}
          <button onClick={() => setMsg(null)} className="ml-auto">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Búsqueda */}
      <div className="rounded-xl border border-gray-200 bg-white p-4 mb-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
              Código
            </label>
            <input
              value={busqCodigo}
              onChange={e => setBusqCodigo(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && buscar()}
              placeholder="Buscar por código..."
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
              Nombre
            </label>
            <input
              value={busqNombre}
              onChange={e => setBusqNombre(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && buscar()}
              placeholder="Buscar por nombre..."
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>
        <div className="flex gap-2 justify-end">
          {busqActiva && (
            <Button variant="outline" size="sm" onClick={limpiar} className="gap-2">
              <X className="h-4 w-4" />Limpiar
            </Button>
          )}
          <Button size="sm" onClick={buscar}
            className="gap-2 bg-blue-600 hover:bg-blue-700 text-white">
            <Search className="h-4 w-4" />Buscar
          </Button>
        </div>
      </div>

      {/* Tabla */}
      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-blue-600 text-white">
                <th className="px-4 py-3 text-left font-semibold text-xs uppercase tracking-wide">
                  Código principal
                </th>
                <th className="px-4 py-3 text-left font-semibold text-xs uppercase tracking-wide">
                  Código auxiliar
                </th>
                <th className="px-4 py-3 text-left font-semibold text-xs uppercase tracking-wide">
                  Nombre
                </th>
                <th className="px-4 py-3 text-right font-semibold text-xs uppercase tracking-wide">
                  Valor
                </th>
                <th className="px-4 py-3 text-center font-semibold text-xs uppercase tracking-wide">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i}>
                    {[...Array(5)].map((_, j) => (
                      <td key={j} className="px-4 py-3">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    <Package className="h-10 w-10 text-gray-300 mx-auto mb-3" />
                    <p className="text-sm font-medium text-gray-500">
                      {busqActiva ? 'No se encontraron resultados' : 'No hay productos registrados'}
                    </p>
                    {!busqActiva && (
                      <p className="text-xs text-gray-400 mt-1">
                        Crea tu primer producto con el botón Nuevo
                      </p>
                    )}
                  </td>
                </tr>
              ) : (
                paginated.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-700">
                      {p.codigo_principal}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-500">
                      {p.codigo_auxiliar || '—'}
                    </td>
                    <td className="px-4 py-3 font-medium text-gray-900 max-w-xs truncate">
                      {p.nombre}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-gray-900">
                      $ {Number(p.valor).toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => abrirEditar(p)}
                          className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-600 transition-colors"
                          title="Editar">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => { setElimTarget(p); setConfirmElim('uno') }}
                          className="p-1.5 rounded-lg hover:bg-red-50 text-red-500 transition-colors"
                          title="Eliminar">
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

        {/* Paginación */}
        {!loading && lista.length > 0 && (
          <div className="border-t border-gray-100 bg-blue-600 px-4 py-2.5 flex items-center justify-between">
            <span className="text-xs text-white font-medium">
              {lista.length} resultado{lista.length !== 1 ? 's' : ''}
            </span>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(1)} disabled={page === 1}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500 transition-colors">
                ⏮
              </button>
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500 transition-colors">
                ◀
              </button>
              <span className="text-xs text-white px-3 font-medium">
                {page} de {totalPages}
              </span>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500 transition-colors">
                ▶
              </button>
              <button onClick={() => setPage(totalPages)} disabled={page === totalPages}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500 transition-colors">
                ⏭
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ══ MODAL CREAR/EDITAR ══ */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h2 className="text-base font-bold text-gray-900">
                {editando ? '✏️ Editar producto' : '+ Nuevo producto'}
              </h2>
              <button onClick={() => setModal(false)}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                    Código principal <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={form.codigo_principal}
                    onChange={e => setForm(p => ({ ...p, codigo_principal: e.target.value }))}
                    placeholder="Ej: PRD001"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 uppercase"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                    Código auxiliar
                  </label>
                  <input
                    value={form.codigo_auxiliar}
                    onChange={e => setForm(p => ({ ...p, codigo_auxiliar: e.target.value }))}
                    placeholder="Opcional"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                  Nombre / descripción <span className="text-red-500">*</span>
                </label>
                <input
                  value={form.nombre}
                  onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))}
                  placeholder="Nombre del producto o servicio"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                  Valor (precio unitario)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 font-medium">$</span>
                  <input
                    type="number" min="0" step="0.01"
                    value={form.valor}
                    onChange={e => setForm(p => ({ ...p, valor: Number(e.target.value) }))}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-gray-300 pl-7 pr-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-gray-100 px-6 py-4">
              <Button variant="outline" onClick={() => setModal(false)}>Cancelar</Button>
              <Button onClick={guardar} disabled={guardando}
                className="bg-blue-600 hover:bg-blue-700 text-white">
                {guardando
                  ? <><RefreshCw className="h-4 w-4 mr-2 animate-spin" />Guardando...</>
                  : editando ? '✓ Actualizar' : '✓ Crear producto'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ══ MODAL CONFIRMAR ELIMINAR ══ */}
      {confirmElim && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center">
            <div className="h-12 w-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="h-6 w-6 text-red-600" />
            </div>
            <h2 className="text-base font-bold text-gray-900 mb-2">
              {confirmElim === 'todos' ? '¿Eliminar todos los productos?' : '¿Eliminar producto?'}
            </h2>
            <p className="text-sm text-gray-500 mb-6">
              {confirmElim === 'todos'
                ? `Se eliminarán ${productos.length} productos permanentemente. Esta acción no se puede deshacer.`
                : `"${elimTarget?.nombre}" será eliminado permanentemente.`}
            </p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1"
                onClick={() => { setConfirmElim(null); setElimTarget(null) }}>
                Cancelar
              </Button>
              <Button className="flex-1 bg-red-600 hover:bg-red-700 text-white"
                onClick={() => confirmElim === 'todos' ? eliminarTodos() : elimTarget && eliminarUno(elimTarget)}>
                Sí, eliminar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
