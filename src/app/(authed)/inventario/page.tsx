'use client'

import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useState, useEffect, useCallback, useMemo } from 'react'
import { readSheetObjects } from '@/lib/excel'
import { useAuth } from '@/contexts/auth-context'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  Plus, Trash2, Download,
  Package, AlertCircle, CheckCircle2, X, FolderTree, Upload, BookOpenCheck,
} from 'lucide-react'
import { InventoryList } from './_components/inventory-list'
import { InventoryImportDialog } from './_components/inventory-import-dialog'
import { InventoryCategoryDialog } from './_components/inventory-category-dialog'
import { InventoryProductDialog } from './_components/inventory-product-dialog'

import {
  ALLOWED_PRODUCT_IMAGE_TYPES,
  CODIGOS_ICE,
  DEFAULT_CATEGORY_FORM,
  DEFAULT_FORM,
  MAX_PRODUCT_IMAGE_SIZE,
  MAX_PRODUCT_IMAGE_SIZE_MB,
  PER_PAGE,
  type Categoria,
  type Producto,
  type Proveedor,
  type PresentacionForm,
} from './_lib/inventory-catalogs'
import { isServiceProduct } from '@/lib/sales-accounts-core'

export default function ProductosServiciosPage() {
  const { userProfile, user } = useAuth()
  const companyId = userProfile?.activeCompanyId

  const [productos, setProductos] = useState<Producto[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(false)
  const [modalCategoria, setModalCategoria] = useState(false)
  const [modalImportar, setModalImportar] = useState(false)
  const [editando, setEditando] = useState<Producto | null>(null)
  const [categoriaEditando, setCategoriaEditando] = useState<Categoria | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [guardandoCategoria, setGuardandoCategoria] = useState(false)
  const [importando, setImportando] = useState(false)
  const [confirmElim, setConfirmElim] = useState<'uno' | 'todos' | null>(null)
  const [confirmCategoriaElim, setConfirmCategoriaElim] = useState<Categoria | null>(null)
  const [elimTarget, setElimTarget] = useState<Producto | null>(null)
  const [form, setForm] = useState({ ...DEFAULT_FORM })
  const [categoryForm, setCategoryForm] = useState({ ...DEFAULT_CATEGORY_FORM })
  const [importFile, setImportFile] = useState<File | null>(null)
  const [productImageFile, setProductImageFile] = useState<File | null>(null)
  const [productImagePreview, setProductImagePreview] = useState<string | null>(null)
  const [busqCodigo, setBusqCodigo] = useState('')
  const [busqNombre, setBusqNombre] = useState('')
  const [busqCategoria, setBusqCategoria] = useState('todas')
  const [busqProveedor, setBusqProveedor] = useState('todos')
  const [busqActiva, setBusqActiva] = useState(false)
  const [page, setPage] = useState(1)
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null)
  const [iceSearch, setIceSearch] = useState('')
  const [kardexActivo, setKardexActivo] = useState(false)

  const getProductImageToken = useCallback(async () => {
    if (!user) throw new Error('No hay usuario autenticado')
    return user.getIdToken()
  }, [user])

  const apiRequest = useCallback(async (url: string, body: Record<string, unknown>) => {
    if (!user) throw new Error('No hay usuario autenticado')
    const token = await user.getIdToken()
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok) {
      throw new Error(data?.error || 'No se pudo completar la operacion.')
    }
    return data
  }, [user])

  const cargar = useCallback(async () => {
    if (!companyId || !user) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch(`/api/inventario/list?companyId=${encodeURIComponent(companyId)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar inventario.')
      }

      setCategorias((result?.categorias ?? []) as Categoria[])
      setProveedores((result?.proveedores ?? []) as Proveedor[])
      setProductos((result?.productos ?? []) as Producto[])
      setKardexActivo(result?.kardexActivo === true)
    } finally { setLoading(false) }
  }, [companyId, user])

  useEffect(() => { void cargar() }, [cargar])

  useEffect(() => {
    return () => {
      if (productImagePreview) URL.revokeObjectURL(productImagePreview)
    }
  }, [productImagePreview])

  function flash(t: string, ok = true) {
    setMsg({ t, ok })
    setTimeout(() => setMsg(null), 4000)
  }

  const lista = useMemo(() => (
    busqActiva
      ? productos.filter(p =>
          (!busqCodigo || [p.codigo_principal, p.codigo_barras, ...(p.presentaciones ?? []).map(x => x.codigo_barras)].some(c => (c || '').toLowerCase().includes(busqCodigo.trim().toLowerCase()))) &&
          (!busqNombre || p.nombre.toLowerCase().includes(busqNombre.toLowerCase())) &&
          (busqCategoria === 'todas' || p.categoria_id === busqCategoria) &&
          (busqProveedor === 'todos' || (p.proveedor_ids || []).includes(busqProveedor))
        )
      : productos
  ), [productos, busqActiva, busqCodigo, busqNombre, busqCategoria, busqProveedor])

  const totalPages = Math.max(1, Math.ceil(lista.length / PER_PAGE))
  const paginated = lista.slice((page - 1) * PER_PAGE, page * PER_PAGE)

  function buscar() { setBusqActiva(true); setPage(1) }
  function limpiar() {
    setBusqCodigo('')
    setBusqNombre('')
    setBusqCategoria('todas')
    setBusqProveedor('todos')
    setBusqActiva(false)
    setPage(1)
  }

  function abrirNuevo() {
    setEditando(null)
    setForm({ ...DEFAULT_FORM })
    setProductImageFile(null)
    setProductImagePreview(null)
    setIceSearch('')
    setModal(true)
  }

  function abrirEditar(p: Producto) {
    setEditando(p)
    setForm({
      codigo_principal: p.codigo_principal,
      codigo_auxiliar: p.codigo_auxiliar || '',
      codigo_barras: p.codigo_barras || '',
      nombre: p.nombre,
      tipo: p.tipo || 'producto',
      categoria_id: p.categoria_id || '',
      proveedor_principal_id: p.proveedor_principal_id || '',
      proveedores: p.proveedor_ids || [],
      presentaciones: p.presentaciones || [],
      image_url: p.image_url || '',
      image_pathname: p.image_pathname || '',
      image_name: p.image_name || '',
      unidad_medida: p.unidad_medida || 'unidad',
      cantidad: p.cantidad ?? 0,
      stock_minimo: p.stock_minimo ?? '',
      precio_unitario: p.precio_unitario,
      info_adicional: p.info_adicional || '',
      tarifa_iva: p.tarifa_iva || '',
      aplica_iva_turismo: p.aplica_iva_turismo || false,
      aplica_ice: p.aplica_ice || false,
      codigo_ice: p.codigo_ice || '3000',
    })
    setProductImageFile(null)
    setProductImagePreview(null)
    setIceSearch('')
    setModal(true)
  }

  function abrirNuevaCategoria() {
    setCategoriaEditando(null)
    setCategoryForm({ ...DEFAULT_CATEGORY_FORM })
    setModalCategoria(true)
  }

  function abrirEditarCategoria(categoria: Categoria) {
    setCategoriaEditando(categoria)
    setCategoryForm({
      nombre: categoria.nombre,
      descripcion: categoria.descripcion || '',
    })
    setModalCategoria(true)
  }

  async function guardar() {
    if (!form.codigo_principal.trim()) { flash('El código principal es requerido', false); return }
    if (!form.nombre.trim()) { flash('El nombre es requerido', false); return }
    if (!form.categoria_id) { flash('Selecciona una categoría', false); return }
    if (!form.tarifa_iva) { flash('Selecciona la tarifa IVA', false); return }
    if (!companyId) return
    setGuardando(true)
    try {
      let imageData = {
        image_url: form.image_url || null,
        image_pathname: form.image_pathname || null,
        image_name: form.image_name || null,
      }

      if (productImageFile) {
        if (!user) throw new Error('No hay usuario autenticado para subir la imagen')
        const token = await user.getIdToken()
        const formData = new FormData()
        formData.append('file', productImageFile)
        formData.append('companyId', companyId)
        formData.append('scope', 'product-image')

        const uploadResponse = await fetch('/api/blob/upload', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        })

        if (!uploadResponse.ok) {
          const errorData = await uploadResponse.json().catch(() => null)
          throw new Error(errorData?.error || 'No se pudo subir la imagen del producto')
        }

        const uploadResult = await uploadResponse.json()
        imageData = {
          image_url: String(uploadResult.downloadPath || ''),
          image_pathname: String(uploadResult.pathname || ''),
          image_name: productImageFile.name,
        }
      }

      const data: Record<string, unknown> = {
        codigo_principal: form.codigo_principal.trim().toUpperCase().slice(0, 25),
        codigo_auxiliar: form.codigo_auxiliar.trim().slice(0, 25) || null,
        codigo_barras: form.codigo_barras.trim(),
        nombre: form.nombre.trim(),
        tipo: form.tipo,
        categoria_id: form.categoria_id,
        proveedor_principal_id: form.proveedor_principal_id || null,
        proveedores: form.proveedores,
        presentaciones: form.presentaciones,
        ...imageData,
        unidad_medida: form.unidad_medida,
        cantidad: Math.max(0, Number(form.cantidad) || 0),
        stock_minimo: form.stock_minimo === '' ? null : Math.max(0, Number(form.stock_minimo) || 0),
        precio_unitario: Number(form.precio_unitario) || 0,
        info_adicional: form.info_adicional.trim() || null,
        tarifa_iva: form.tarifa_iva,
        aplica_iva_turismo: form.aplica_iva_turismo,
        aplica_ice: form.aplica_ice,
        codigo_ice: form.aplica_ice ? form.codigo_ice : null,
        updated_at: new Date().toISOString(),
      }

      await apiRequest('/api/inventario/products/upsert', {
        companyId,
        productId: editando?.id || null,
        product: data,
      })
      flash(editando ? 'Producto actualizado' : 'Producto creado')

      setModal(false)
      await cargar()
    } catch (error: any) {
      flash(error.message || 'Error al guardar', false)
    } finally {
      setGuardando(false)
    }
  }

  async function guardarCategoria() {
    if (!categoryForm.nombre.trim()) { flash('El nombre de la categoria es requerido', false); return }
    if (!companyId) return
    setGuardandoCategoria(true)
    try {
      let newCategoryId: string | null = null
      if (categoriaEditando) {
        await apiRequest('/api/inventario/categories/upsert', {
          companyId,
          categoryId: categoriaEditando.id,
          nombre: categoryForm.nombre.trim(),
          descripcion: categoryForm.descripcion.trim(),
        })
        flash('Categoria actualizada')
      } else {
        const result = await apiRequest('/api/inventario/categories/upsert', {
          companyId,
          nombre: categoryForm.nombre.trim(),
          descripcion: categoryForm.descripcion.trim(),
        })
        newCategoryId = String(result.categoryId || '')
        flash('Categoria creada')
      }
      if (newCategoryId) setForm(prev => ({ ...prev, categoria_id: newCategoryId }))
      setModalCategoria(false)
      setCategoriaEditando(null)
      await cargar()
    } catch (error: any) {
      flash(error.message || 'Error al guardar la categoria', false)
    } finally {
      setGuardandoCategoria(false)
    }
  }

  async function eliminarCategoria(categoria: Categoria) {
    if (!companyId) return
    const productosCategoria = productos.filter(p => p.categoria_id === categoria.id)
    if (productosCategoria.length > 0) {
      flash(`No se puede eliminar. Hay ${productosCategoria.length} producto${productosCategoria.length !== 1 ? 's' : ''} usando esta categoria.`, false)
      setConfirmCategoriaElim(null)
      return
    }

    try {
      await apiRequest('/api/inventario/categories/delete', { companyId, categoryId: categoria.id })
      flash('Categoria eliminada')
      setConfirmCategoriaElim(null)
      if (form.categoria_id === categoria.id) {
        setForm(prev => ({ ...prev, categoria_id: '' }))
      }
      await cargar()
    } catch (error: any) {
      flash(error.message || 'Error al eliminar la categoria', false)
    }
  }

  async function eliminarUno(p: Producto) {
    if (!companyId) return
    try {
      await apiRequest('/api/inventario/products/delete', { companyId, productId: p.id })
      flash('Producto eliminado')
      setConfirmElim(null)
      setElimTarget(null)
      await cargar()
    } catch (error: any) {
      flash(error.message || 'Error al eliminar', false)
    }
  }

  async function eliminarTodos() {
    if (!companyId) return
    try {
      await apiRequest('/api/inventario/products/delete', { companyId, deleteAll: true })
      flash('Todos los productos eliminados')
      setConfirmElim(null)
      await cargar()
    } catch (error: any) {
      flash(error.message || 'Error al eliminar', false)
    }
  }

  function descargarCSV() {
    const header = 'Categoría,Código Principal,Código Auxiliar,Código Barras,Nombre,Proveedor,Unidad,Cantidad,Precio,Tarifa IVA,ICE'
    const rows = productos.map(p =>
      `${p.categoria_nombre || ''},${p.codigo_principal},${p.codigo_auxiliar || ''},${p.codigo_barras || ''},${p.nombre},${(p.proveedor_nombres || []).join('|')},${p.unidad_medida || 'unidad'},${p.cantidad ?? 0},${p.precio_unitario},${p.tarifa_iva},${p.aplica_ice ? p.codigo_ice : 'No'}`
    )
    const csv = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `productos_${hoyEcuador()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const iceFiltered = iceSearch
    ? CODIGOS_ICE.filter(c => c.l.toLowerCase().includes(iceSearch.toLowerCase()))
    : CODIGOS_ICE

  const f = (k: string, v: string | number | boolean | string[] | PresentacionForm[]) => setForm(p => {
    const siguiente = { ...p, [k]: v }
    // Al crear en una categoría de servicios se propone «Servicio»; la persona puede cambiarlo.
    if (k === 'categoria_id' && !editando) {
      const nombre = categorias.find(c => c.id === v)?.nombre || ''
      siguiente.tipo = isServiceProduct({ categoria_nombre: nombre }) ? 'servicio' : 'producto'
    }
    return siguiente
  })

  function seleccionarImagenProducto(file: File | null) {
    if (productImagePreview) URL.revokeObjectURL(productImagePreview)

    if (!file) {
      setProductImageFile(null)
      setProductImagePreview(null)
      return
    }

    if (!ALLOWED_PRODUCT_IMAGE_TYPES.includes(file.type)) {
      setProductImageFile(null)
      setProductImagePreview(null)
      flash('La imagen debe ser PNG, JPG o WebP.', false)
      return
    }

    if (file.size > MAX_PRODUCT_IMAGE_SIZE) {
      setProductImageFile(null)
      setProductImagePreview(null)
      flash(`La imagen pesa ${(file.size / 1024 / 1024).toFixed(2)} MB. El máximo permitido es ${MAX_PRODUCT_IMAGE_SIZE_MB} MB.`, false)
      return
    }

    setProductImageFile(file)
    setProductImagePreview(file ? URL.createObjectURL(file) : null)
  }

  function abrirImportar() {
    setImportFile(null)
    setModalImportar(true)
  }

  function normalizarClave(value: string) {
    return value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
  }

  function valorFila(row: Record<string, unknown>, aliases: string[]) {
    const normalized = Object.fromEntries(
      Object.entries(row).map(([key, value]) => [normalizarClave(key), value])
    )
    for (const alias of aliases) {
      const value = normalized[normalizarClave(alias)]
      if (value !== undefined && value !== null) return String(value).trim()
    }
    return ''
  }

  function normalizarProductoImportado(row: Record<string, unknown>) {
    return {
      codigo_principal: valorFila(row, ['codigo_principal', 'codigoprincipal', 'codigo', 'sku']).toUpperCase().slice(0, 25),
      codigo_auxiliar: valorFila(row, ['codigo_auxiliar', 'codigoauxiliar', 'auxiliar']).slice(0, 25),
      codigo_barras: valorFila(row, ['codigo_barras', 'codigobarras', 'codigo_de_barras', 'ean', 'gtin', 'upc']),
      nombre: valorFila(row, ['nombre', 'producto', 'descripcion']),
      categoria_nombre: valorFila(row, ['categoria', 'categoria_nombre']) || 'Sin categoria',
      unidad_medida: valorFila(row, ['unidad_medida', 'unidad']) || 'unidad',
      cantidad: Number(valorFila(row, ['cantidad', 'stock', 'existencia', 'existencias'])) || 0,
      precio_unitario: Number(valorFila(row, ['precio_unitario', 'preciounitario', 'precio', 'costo'])) || 0,
      tarifa_iva: valorFila(row, ['tarifa_iva', 'tarifaiva', 'iva']) || '15',
      info_adicional: valorFila(row, ['info_adicional', 'informacion_adicional', 'detalle']),
      proveedor_ruc: valorFila(row, ['proveedor_ruc', 'ruc_proveedor', 'identificacion_proveedor', 'ruc']),
      proveedor_nombre: valorFila(row, ['proveedor_nombre', 'proveedor', 'nombre_proveedor', 'razonsocial', 'razon_social']),
      proveedor_email: valorFila(row, ['proveedor_email', 'email_proveedor']),
      proveedor_telefono: valorFila(row, ['proveedor_telefono', 'telefono_proveedor']),
    }
  }

  async function leerArchivoImportacion(file: File) {
    const extension = file.name.split('.').pop()?.toLowerCase()

    if (extension === 'xlsx' || extension === 'xls') {
      const buffer = await file.arrayBuffer()
      return readSheetObjects(buffer, { fileName: file.name })
    }

    if (extension === 'xml') {
      const text = await file.text()
      const xml = new DOMParser().parseFromString(text, 'application/xml')
      const parseError = xml.querySelector('parsererror')
      if (parseError) throw new Error('El XML no tiene un formato valido.')

      const proveedorRuc = xml.querySelector('infoTributaria > ruc, ruc')?.textContent || ''
      const proveedorNombre = xml.querySelector('infoTributaria > razonSocial, razonSocial')?.textContent || ''
      const nodes = Array.from(xml.querySelectorAll('producto, item, servicio, detalle'))
      return nodes.map((node) => {
        const row: Record<string, unknown> = {}
        Array.from(node.children).forEach((child) => {
          row[child.tagName] = child.textContent || ''
        })
        if (proveedorRuc && !row.proveedor_ruc) row.proveedor_ruc = proveedorRuc
        if (proveedorNombre && !row.proveedor_nombre) row.proveedor_nombre = proveedorNombre
        return row
      })
    }

    throw new Error('Solo se aceptan archivos Excel .xlsx o XML .xml.')
  }

  async function importarLote() {
    if (!importFile || !companyId) return
    setImportando(true)
    try {
      const rows = await leerArchivoImportacion(importFile)
      const items = rows.map(normalizarProductoImportado).filter(item => item.codigo_principal && item.nombre)
      if (items.length === 0) throw new Error('No se encontraron productos validos en el archivo.')
      if (items.length > 400) throw new Error('Importa maximo 400 productos por lote.')

      const result = await apiRequest('/api/inventario/import', { companyId, items })
      flash(`Importacion completada: ${result.creados ?? 0} creados, ${result.actualizados ?? 0} actualizados.${result.aviso ? ` ${result.aviso}` : ''}`)
      setModalImportar(false)
      await cargar()
    } catch (error: any) {
      flash(error.message || 'Error al importar archivo', false)
    } finally {
      setImportando(false)
    }
  }

  return (
    <div className="p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold text-gray-900">
            <Package className="h-7 w-7 text-blue-600" />
            Productos y servicios
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {productos.length} productos registrados en {categorias.length} categoría{categorias.length !== 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild className="gap-2">
            <Link href="/inventario/kardex"><BookOpenCheck className="h-4 w-4" />Kardex</Link>
          </Button>
          <Button variant="outline" size="sm" onClick={abrirImportar} className="gap-2">
            <Upload className="h-4 w-4" />Importar Excel/XML
          </Button>
          <Button variant="outline" size="sm" onClick={abrirNuevaCategoria} className="gap-2">
            <FolderTree className="h-4 w-4" />Nueva categoría
          </Button>
          <Button variant="outline" size="sm" onClick={descargarCSV} className="gap-2">
            <Download className="h-4 w-4" />Descargar reporte
          </Button>
          <Button size="sm" variant="destructive" onClick={() => setConfirmElim('todos')}
            disabled={productos.length === 0} className="gap-2">
            <Trash2 className="h-4 w-4" />Eliminar todos
          </Button>
          <Button size="sm" onClick={abrirNuevo}
            className="gap-2 bg-blue-600 text-white hover:bg-blue-700">
            <Plus className="h-4 w-4" />Nuevo
          </Button>
        </div>
      </div>

      {msg && (
        <div className={`mb-5 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${msg.ok ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700'}`}>
          {msg.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          {msg.t}
          <button onClick={() => setMsg(null)} className="ml-auto"><X className="h-4 w-4" /></button>
        </div>
      )}

      <InventoryList
        categorias={categorias}
        proveedores={proveedores}
        loading={loading}
        busqCodigo={busqCodigo}
        setBusqCodigo={setBusqCodigo}
        busqNombre={busqNombre}
        setBusqNombre={setBusqNombre}
        busqCategoria={busqCategoria}
        setBusqCategoria={setBusqCategoria}
        busqProveedor={busqProveedor}
        setBusqProveedor={setBusqProveedor}
        busqActiva={busqActiva}
        buscar={buscar}
        limpiar={limpiar}
        listaLength={lista.length}
        paginated={paginated}
        companyId={companyId}
        getProductImageToken={getProductImageToken}
        abrirEditar={abrirEditar}
        setElimTarget={setElimTarget}
        setConfirmElim={setConfirmElim}
        page={page}
        totalPages={totalPages}
        setPage={setPage}
      />

      <InventoryImportDialog
        open={modalImportar}
        importFile={importFile}
        importando={importando}
        onClose={() => setModalImportar(false)}
        onImport={importarLote}
        setImportFile={setImportFile}
      />

      <InventoryProductDialog
        open={modal}
        editando={editando}
        form={form}
        categorias={categorias}
        proveedores={proveedores}
        companyId={companyId}
        kardexActivo={kardexActivo}
        productImagePreview={productImagePreview}
        productImageFile={productImageFile}
        iceSearch={iceSearch}
        iceFiltered={iceFiltered}
        guardando={guardando}
        f={f}
        getProductImageToken={getProductImageToken}
        seleccionarImagenProducto={seleccionarImagenProducto}
        abrirNuevaCategoria={abrirNuevaCategoria}
        setIceSearch={setIceSearch}
        onClose={() => setModal(false)}
        onSave={guardar}
      />

      <InventoryCategoryDialog
        open={modalCategoria}
        categoriaEditando={categoriaEditando}
        categoryForm={categoryForm}
        categorias={categorias}
        productos={productos}
        guardandoCategoria={guardandoCategoria}
        setCategoryForm={setCategoryForm}
        onClose={() => { setModalCategoria(false); setCategoriaEditando(null) }}
        onSave={guardarCategoria}
        onEdit={abrirEditarCategoria}
        onAskDelete={setConfirmCategoriaElim}
      />

      {confirmCategoriaElim && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-sm overflow-y-auto rounded-2xl bg-white p-6 text-center shadow-xl">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
              <Trash2 className="h-6 w-6 text-red-600" />
            </div>
            <h2 className="mb-2 text-base font-bold text-gray-900">¿Eliminar categoría?</h2>
            <p className="mb-6 text-sm text-gray-500">
              "{confirmCategoriaElim.nombre}" será eliminada si no tiene productos asociados.
            </p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setConfirmCategoriaElim(null)}>
                Cancelar
              </Button>
              <Button
                className="flex-1 bg-red-600 text-white hover:bg-red-700"
                onClick={() => void eliminarCategoria(confirmCategoriaElim)}
              >
                Sí, eliminar
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirmElim && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-sm overflow-y-auto rounded-2xl bg-white p-6 text-center shadow-xl">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
              <Trash2 className="h-6 w-6 text-red-600" />
            </div>
            <h2 className="mb-2 text-base font-bold text-gray-900">
              {confirmElim === 'todos' ? '¿Eliminar todos los productos?' : '¿Eliminar producto?'}
            </h2>
            <p className="mb-6 text-sm text-gray-500">
              {confirmElim === 'todos'
                ? `Se eliminarán ${productos.length} productos permanentemente.`
                : `"${elimTarget?.nombre}" será eliminado permanentemente.`}
            </p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1"
                onClick={() => { setConfirmElim(null); setElimTarget(null) }}>
                Cancelar
              </Button>
              <Button className="flex-1 bg-red-600 text-white hover:bg-red-700"
                onClick={() => confirmElim === 'todos' ? void eliminarTodos() : elimTarget && void eliminarUno(elimTarget)}>
                Sí, eliminar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

