'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import Image from 'next/image'
import * as XLSX from 'xlsx'
import { useAuth } from '@/contexts/auth-context'
import { useFirebase } from '@/firebase'
import {
  collection, doc, getDocs, addDoc, updateDoc,
  deleteDoc, writeBatch, query, orderBy,
} from 'firebase/firestore'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Plus, Search, Trash2, Download, Pencil,
  Package, AlertCircle, CheckCircle2, X, RefreshCw, FolderTree, Upload,
} from 'lucide-react'
import { ProductImageThumbnail } from '@/components/product-image-thumbnail'

const TARIFAS_IVA = [
  { v: '0', l: '0%' },
  { v: '5', l: '5%' },
  { v: '15', l: '15%' },
  { v: 'NOO', l: 'NO OBJETO IMPUESTO' },
  { v: 'EXE', l: 'EXENTO IVA' },
]

const CODIGOS_ICE = [
  { v: '3000', l: '3000 - ICE NO ESPECIFICADO' },
  { v: '3011', l: '3011 - ICE-CIGARRILLOS RUBIOS' },
  { v: '3021', l: '3021 - ICE-CIGARRILLOS NEGROS' },
  { v: '3023', l: '3023 - ICE-PRODUCTOS DEL TABACO Y SUCEDÁNEOS DEL TABACO EXCEPTO CIGARRILLOS' },
  { v: '3031', l: '3031 - ICE-BEBIDAS ALCOHÓLICAS' },
  { v: '3033', l: '3033 - ICE-ALCOHOL' },
  { v: '3041', l: '3041 - ICE-CERVEZA INDUSTRIAL' },
  { v: '3043', l: '3043 - ICE-CERVEZA ARTESANAL' },
  { v: '3051', l: '3051 - ICE-GASEOSAS' },
  { v: '3053', l: '3053 - ICE BEBIDAS GASEOSAS CON ALTO CONTENIDO DE AZUCAR' },
  { v: '3054', l: '3054 - ICE BEBIDAS GASEOSAS CON BAJO CONTENIDO DE AZUCAR' },
  { v: '3061', l: '3061 - ICE-AGUAS MINERALES' },
  { v: '3072', l: '3072 - ICE-CAMIONETAS Y FURGONES CUYO PVP SEA HASTA DE 30000 USD' },
  { v: '3073', l: '3073 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SEA HASTA DE 20000 USD' },
  { v: '3074', l: '3074 - ICE-VEHÍCULOS MOTORIZADOS EXCEPTO CAMIONETAS Y FURGONETAS ENTRE 20000 Y 30000' },
  { v: '3075', l: '3075 - ICE-VEHÍCULOS MOTORIZADOS PVP ENTRE 30000 Y 40000' },
  { v: '3076', l: '3076 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SEA SUPERIOR A 40000 USD' },
  { v: '3077', l: '3077 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 40.000 HASTA 50.000' },
  { v: '3078', l: '3078 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 50.000 HASTA 60.000' },
  { v: '3079', l: '3079 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 60.000 HASTA 70.000' },
  { v: '3080', l: '3080 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 70.000' },
  { v: '3081', l: '3081 - ICE-AVIONES, TRICARES, YATES, BARCOS DE REC' },
  { v: '3092', l: '3092 - ICE-SERVICIOS DE TELEVISIÓN PREPAGADA' },
  { v: '3093', l: '3093 - ICE-SERVICIOS TELEFONÍA' },
  { v: '3101', l: '3101 - ICE BEBIDAS ENERGIZANTES' },
  { v: '3111', l: '3111 - ICE BEBIDAS NO ALCOHOLICAS' },
  { v: '3171', l: '3171 - ICE VEHÍCULOS HÍBRIDOS O ELÉCTRICOS CUYO PVP SEA DE HASTA USD. 35.000' },
  { v: '3172', l: '3172 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 35.000 HASTA USD 40.000' },
  { v: '3173', l: '3173 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 40.000 HASTA USD 50.000' },
  { v: '3175', l: '3175 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 60.000 HASTA USD 70.000' },
  { v: '3176', l: '3176 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 70.000' },
  { v: '3532', l: '3532 - ICE IMPOR. ALCOHOL SENAE' },
  { v: '3533', l: '3533 - ICE IMPOR. BEBIDAS ALCOHÓLICAS SENAE' },
  { v: '3541', l: '3541 - ICE CERVEZA INDUSTRIAL' },
  { v: '3542', l: '3542 - ICE CIGARRILLOS RUBIOS SENAE' },
  { v: '3543', l: '3543 - ICE CIGARRILLOS NEGROS SENAE' },
  { v: '3544', l: '3544 - ICE PRODUCTOS DEL TABACO Y SUCEDANEOS DEL TABACO EXCEPTO CIGARRILLOS CAE' },
  { v: '3545', l: '3545 - ICE CERVEZA ARTESANAL SENAE' },
  { v: '3551', l: '3551 - ICE BEBIDAS GASEOSAS CAE' },
  { v: '3552', l: '3552 - ICE BEBIDAS GASEOSAS CON ALTO CONTENIDO DE AZUCAR SENAE' },
  { v: '3553', l: '3553 - ICE BEBIDAS GASEOSAS CON BAJO CONTENIDO DE AZUCAR SENAE' },
  { v: '3581', l: '3581 - ICE AERONAVES CAE' },
  { v: '3582', l: '3582 - ICE AVIONES, AVIONETAS Y HELICOPTEROS EXCT. AQUELLOS DESTINADOS AL TRANS. CAE' },
  { v: '3601', l: '3601 - ICE BEBIDAS ENERGIZANTES SENAE' },
  { v: '3602', l: '3602 - ICE BEBIDAS NO ALCOHOLICAS SENAE' },
  { v: '3610', l: '3610 - ICE-PERFUMES Y AGUAS DE TOCADOR' },
  { v: '3620', l: '3620 - ICE-VIDEOJUEGOS' },
  { v: '3630', l: '3630 - ICE-ARMAS DE FUEGO, ARMAS DEPORTIVAS Y MUNICIONES' },
  { v: '3640', l: '3640 - ICE-FOCOS INCANDESCENTES' },
  { v: '3650', l: '3650 - ICE-SERVICIOS DE CASINOS, SALAS DE JUEGO Y OTROS JUEGOS DE AZAR' },
  { v: '3660', l: '3660 - ICE-CUOTAS MEMBRESIAS AFILIACIONES ACCIONES' },
  { v: '3670', l: '3670 - ICE COCINAS, CALEFONES Y OTROS DE USO DOMÉSTICO A GAS SRI' },
  { v: '3680', l: '3680 - ICE FUNDAS PLASTICAS' },
  { v: '3681', l: '3681 - ICE SERVICIOS DE TELEFONIA MOVIL PERSONAS NATURALES' },
  { v: '3682', l: '3682 - ICE CONSUMIBLES TABACO CALENTADO Y LIQUIDOS CON NICOTINA SRI' },
  { v: '3683', l: '3683 - ICE CONSUMIBLES TABACO CALENTADO Y LIQUIDOS CON NICOTINA SENAE' },
  { v: '3684', l: '3684 - ICE VEHICULOS MOTORIZADOS CAMIONETAS Y DE RESCATE CUYO PVP SEA HASTA DE 30000' },
  { v: '3710', l: '3710 - ICE PERFUMES AGUAS DE TOCADOR CAE' },
  { v: '3720', l: '3720 - ICE VIDEO JUEGOS CAE' },
  { v: '3730', l: '3730 - ICE IMPORTACIONES ARMAS DE FUEGO, ARMAS DEPORTIVAS Y MUNICIONES CAE' },
  { v: '3740', l: '3740 - ICE FOCOS INCANDECENTES CAE' },
  { v: '3770', l: '3770 - ICE COCINAS, CALEFONES Y OTROS DE USO DOMÉSTICO A GAS SENAE' },
  { v: '3870', l: '3870 - ICE-CAMIONETAS Y FURGONES CUYO PVP SEA HASTA DE 30000 USD SENAE' },
  { v: '3871', l: '3871 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SEA HASTA DE 20000 USD SENAE' },
  { v: '3872', l: '3872 - ICE-VEH MOTORIZADOS EXCEPTO CAMIONETAS Y FURGONETAS ENTRE 20000 Y 30000 SENAE' },
  { v: '3873', l: '3873 - ICE-VEHÍCULOS MOTORIZADOS PVP ENTRE 30000 Y 40000 SENAE' },
  { v: '3874', l: '3874 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 40.000 HASTA 50.000 SENAE' },
  { v: '3875', l: '3875 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 50.000 HASTA 60.000 SENAE' },
  { v: '3876', l: '3876 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 60.000 HASTA 70.000 SENAE' },
  { v: '3877', l: '3877 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 70.000 SENAE' },
  { v: '3878', l: '3878 - ICE-AVIONES, TRICARES, YATES, BARCOS DE REC SENAE' },
  { v: '3880', l: '3880 - ICE VEHÍCULOS HÍBRIDOS O ELÉCTRICOS CUYO PVP SEA DE HASTA USD. 35.000 SENAE' },
  { v: '3881', l: '3881 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 35.000 HASTA USD 40.000 SENAE' },
  { v: '3882', l: '3882 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 40.000 HASTA USD 50.000 SENAE' },
  { v: '3883', l: '3883 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 50.000 HASTA USD 60.000 SENAE' },
  { v: '3884', l: '3884 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 60.000 HASTA USD 70.000 SENAE' },
  { v: '3885', l: '3885 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 70.000 SENAE' },
]

type Producto = {
  id: string
  codigo_principal: string
  codigo_auxiliar?: string
  nombre: string
  categoria_id?: string
  categoria_nombre?: string
  proveedor_ids?: string[]
  proveedor_nombres?: string[]
  proveedor_rucs?: string[]
  proveedor_principal_id?: string | null
  proveedor_principal_nombre?: string | null
  image_url?: string | null
  image_pathname?: string | null
  image_name?: string | null
  unidad_medida?: string
  cantidad?: number
  precio_unitario: number
  info_adicional?: string
  tarifa_iva: string
  aplica_iva_turismo: boolean
  aplica_ice: boolean
  codigo_ice?: string
  created_at: string
  updated_at?: string
}

type Categoria = {
  id: string
  nombre: string
  descripcion?: string
  created_at: string
  updated_at?: string
}

type Proveedor = {
  id: string
  nombre: string
  ruc?: string
  email?: string
  telefono?: string
  estado?: 'Activo' | 'Inactivo'
}

const DEFAULT_FORM = {
  codigo_principal: '',
  codigo_auxiliar: '',
  nombre: '',
  categoria_id: '',
  proveedor_principal_id: '',
  image_url: '',
  image_pathname: '',
  image_name: '',
  unidad_medida: 'unidad',
  cantidad: 0,
  precio_unitario: 0,
  info_adicional: '',
  tarifa_iva: '',
  aplica_iva_turismo: false,
  aplica_ice: false,
  codigo_ice: '3000',
}

const DEFAULT_CATEGORY_FORM = {
  nombre: '',
  descripcion: '',
}

const UNIT_OPTIONS = [
  'unidad',
  'gramos',
  'kilogramos',
  'libras',
  'mililitros',
  'litros',
  'galones',
] as const

const PER_PAGE = 10
const MAX_PRODUCT_IMAGE_SIZE_MB = 2
const MAX_PRODUCT_IMAGE_SIZE = MAX_PRODUCT_IMAGE_SIZE_MB * 1024 * 1024
const ALLOWED_PRODUCT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export default function ProductosServiciosPage() {
  const { userProfile, user } = useAuth()
  const { firestore } = useFirebase() as any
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

  const getProductImageToken = useCallback(async () => {
    if (!user) throw new Error('No hay usuario autenticado')
    return user.getIdToken()
  }, [user])

  const cargar = useCallback(async () => {
    if (!firestore || !companyId) return
    setLoading(true)
    try {
      const [productosSnap, categoriasSnap, proveedoresSnap] = await Promise.all([
        getDocs(query(collection(firestore, 'companies', companyId, 'productos'), orderBy('created_at', 'desc'))),
        getDocs(query(collection(firestore, 'companies', companyId, 'product_categories'), orderBy('nombre'))),
        getDocs(query(collection(firestore, 'companies', companyId, 'proveedores'), orderBy('nombre'))),
      ])

      const categoriasData = categoriasSnap.docs.map(d => ({ id: d.id, ...d.data() } as Categoria))
      const proveedoresData = proveedoresSnap.docs.map(d => ({ id: d.id, ...d.data() } as Proveedor))
      const productosData = productosSnap.docs
        .map(d => ({ id: d.id, ...d.data() } as Producto))
        .sort((a, b) => {
          const catA = (a.categoria_nombre || '').toLowerCase()
          const catB = (b.categoria_nombre || '').toLowerCase()
          if (catA !== catB) return catA.localeCompare(catB)
          return a.nombre.localeCompare(b.nombre)
        })

      setCategorias(categoriasData)
      setProveedores(proveedoresData)
      setProductos(productosData)
    } finally { setLoading(false) }
  }, [firestore, companyId])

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
          (!busqCodigo || p.codigo_principal.toLowerCase().includes(busqCodigo.toLowerCase())) &&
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
      nombre: p.nombre,
      categoria_id: p.categoria_id || '',
      proveedor_principal_id: p.proveedor_principal_id || '',
      image_url: p.image_url || '',
      image_pathname: p.image_pathname || '',
      image_name: p.image_name || '',
      unidad_medida: p.unidad_medida || 'unidad',
      cantidad: p.cantidad ?? 0,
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
    if (!firestore || !companyId) return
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

      const categoria = categorias.find(c => c.id === form.categoria_id)
      if (!categoria) { flash('La categoría seleccionada no existe', false); return }
      const proveedorPrincipal = proveedores.find(p => p.id === form.proveedor_principal_id)

      const data: Record<string, unknown> = {
        codigo_principal: form.codigo_principal.trim().toUpperCase().slice(0, 25),
        codigo_auxiliar: form.codigo_auxiliar.trim().slice(0, 25) || null,
        nombre: form.nombre.trim(),
        categoria_id: categoria.id,
        categoria_nombre: categoria.nombre,
        proveedor_ids: proveedorPrincipal ? [proveedorPrincipal.id] : [],
        proveedor_nombres: proveedorPrincipal ? [proveedorPrincipal.nombre] : [],
        proveedor_rucs: proveedorPrincipal?.ruc ? [proveedorPrincipal.ruc] : [],
        proveedor_principal_id: proveedorPrincipal?.id || null,
        proveedor_principal_nombre: proveedorPrincipal?.nombre || null,
        ...imageData,
        unidad_medida: form.unidad_medida,
        cantidad: Math.max(0, Number(form.cantidad) || 0),
        precio_unitario: Number(form.precio_unitario) || 0,
        info_adicional: form.info_adicional.trim() || null,
        tarifa_iva: form.tarifa_iva,
        aplica_iva_turismo: form.aplica_iva_turismo,
        aplica_ice: form.aplica_ice,
        codigo_ice: form.aplica_ice ? form.codigo_ice : null,
        updated_at: new Date().toISOString(),
      }

      if (editando) {
        await updateDoc(doc(firestore, 'companies', companyId, 'productos', editando.id), data)
        flash('Producto actualizado ✓')
      } else {
        await addDoc(collection(firestore, 'companies', companyId, 'productos'), {
          ...data,
          created_at: new Date().toISOString(),
        })
        flash('Producto creado ✓')
      }

      setModal(false)
      await cargar()
    } catch {
      flash('Error al guardar', false)
    } finally {
      setGuardando(false)
    }
  }

  async function guardarCategoria() {
    if (!categoryForm.nombre.trim()) { flash('El nombre de la categoría es requerido', false); return }
    if (!firestore || !companyId) return
    setGuardandoCategoria(true)
    try {
      const categoria: Record<string, unknown> = {
        nombre: categoryForm.nombre.trim(),
        descripcion: categoryForm.descripcion.trim() || null,
        updated_at: new Date().toISOString(),
      }
      if (categoriaEditando) {
        await updateDoc(doc(firestore, 'companies', companyId, 'product_categories', categoriaEditando.id), categoria)

        const productosCategoria = productos.filter(p => p.categoria_id === categoriaEditando.id)
        if (productosCategoria.length > 0) {
          const batch = writeBatch(firestore)
          productosCategoria.forEach(p => {
            batch.update(doc(firestore, 'companies', companyId, 'productos', p.id), {
              categoria_nombre: categoryForm.nombre.trim(),
              updated_at: new Date().toISOString(),
            })
          })
          await batch.commit()
        }

        flash('Categoría actualizada ✓')
      } else {
        categoria.created_at = new Date().toISOString()
        const ref = await addDoc(collection(firestore, 'companies', companyId, 'product_categories'), categoria)
        setForm(prev => ({ ...prev, categoria_id: ref.id }))
        flash('Categoría creada ✓')
      }
      setModalCategoria(false)
      setCategoriaEditando(null)
      await cargar()
    } catch {
      flash('Error al guardar la categoría', false)
    } finally {
      setGuardandoCategoria(false)
    }
  }

  async function eliminarCategoria(categoria: Categoria) {
    if (!firestore || !companyId) return
    const productosCategoria = productos.filter(p => p.categoria_id === categoria.id)
    if (productosCategoria.length > 0) {
      flash(`No se puede eliminar. Hay ${productosCategoria.length} producto${productosCategoria.length !== 1 ? 's' : ''} usando esta categoría.`, false)
      setConfirmCategoriaElim(null)
      return
    }

    try {
      await deleteDoc(doc(firestore, 'companies', companyId, 'product_categories', categoria.id))
      flash('Categoría eliminada')
      setConfirmCategoriaElim(null)
      if (form.categoria_id === categoria.id) {
        setForm(prev => ({ ...prev, categoria_id: '' }))
      }
      await cargar()
    } catch {
      flash('Error al eliminar la categoría', false)
    }
  }

  async function eliminarUno(p: Producto) {
    if (!firestore || !companyId) return
    try {
      await deleteDoc(doc(firestore, 'companies', companyId, 'productos', p.id))
      flash('Producto eliminado')
      setConfirmElim(null)
      setElimTarget(null)
      await cargar()
    } catch {
      flash('Error al eliminar', false)
    }
  }

  async function eliminarTodos() {
    if (!firestore || !companyId) return
    try {
      const batch = writeBatch(firestore)
      productos.forEach(p => batch.delete(doc(firestore, 'companies', companyId, 'productos', p.id)))
      await batch.commit()
      flash('Todos los productos eliminados')
      setConfirmElim(null)
      await cargar()
    } catch {
      flash('Error al eliminar', false)
    }
  }

  function descargarCSV() {
    const header = 'Categoría,Código Principal,Código Auxiliar,Nombre,Proveedor,Unidad,Cantidad,Precio,Tarifa IVA,ICE'
    const rows = productos.map(p =>
      `${p.categoria_nombre || ''},${p.codigo_principal},${p.codigo_auxiliar || ''},${p.nombre},${(p.proveedor_nombres || []).join('|')},${p.unidad_medida || 'unidad'},${p.cantidad ?? 0},${p.precio_unitario},${p.tarifa_iva},${p.aplica_ice ? p.codigo_ice : 'No'}`
    )
    const csv = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `productos_${new Date().toISOString().split('T')[0]}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const iceFiltered = iceSearch
    ? CODIGOS_ICE.filter(c => c.l.toLowerCase().includes(iceSearch.toLowerCase()))
    : CODIGOS_ICE

  const f = (k: string, v: string | number | boolean) => setForm(p => ({ ...p, [k]: v }))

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
      const workbook = XLSX.read(buffer, { type: 'array' })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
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

    throw new Error('Solo se aceptan archivos Excel .xlsx/.xls o XML .xml.')
  }

  async function asegurarCategoria(nombre: string, cache: Map<string, Categoria>) {
    if (!companyId) throw new Error('Empresa activa no disponible.')
    const key = nombre.trim().toLowerCase()
    const existing = cache.get(key)
    if (existing) return existing

    const data = {
      nombre: nombre.trim() || 'Sin categoria',
      descripcion: 'Creada desde carga masiva',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    const ref = await addDoc(collection(firestore, 'companies', companyId, 'product_categories'), data)
    const categoria = { id: ref.id, ...data }
    cache.set(key, categoria)
    return categoria
  }

  async function asegurarProveedor(item: ReturnType<typeof normalizarProductoImportado>, cache: Map<string, Proveedor>) {
    if (!companyId) throw new Error('Empresa activa no disponible.')
    const key = (item.proveedor_ruc || item.proveedor_nombre).trim().toLowerCase()
    if (!key) return null
    const existing = cache.get(key)
    if (existing) return existing

    const data = {
      nombre: item.proveedor_nombre || `Proveedor ${item.proveedor_ruc}`,
      ruc: item.proveedor_ruc || '',
      email: item.proveedor_email || '',
      telefono: item.proveedor_telefono || '',
      tipoId: item.proveedor_ruc ? 'ruc' : 'cedula',
      estado: 'Activo' as const,
      direccion: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    const ref = await addDoc(collection(firestore, 'companies', companyId, 'proveedores'), data)
    const proveedor = { id: ref.id, ...data }
    cache.set(key, proveedor)
    if (item.proveedor_ruc) cache.set(item.proveedor_ruc.trim().toLowerCase(), proveedor)
    if (item.proveedor_nombre) cache.set(item.proveedor_nombre.trim().toLowerCase(), proveedor)
    return proveedor
  }

  async function importarLote() {
    if (!importFile || !firestore || !companyId) return
    setImportando(true)
    try {
      const rows = await leerArchivoImportacion(importFile)
      const items = rows.map(normalizarProductoImportado).filter(item => item.codigo_principal && item.nombre)
      if (items.length === 0) throw new Error('No se encontraron productos validos en el archivo.')
      if (items.length > 400) throw new Error('Importa maximo 400 productos por lote.')

      const categoriasCache = new Map(categorias.map(c => [c.nombre.trim().toLowerCase(), c]))
      const proveedoresCache = new Map<string, Proveedor>()
      proveedores.forEach(p => {
        if (p.ruc) proveedoresCache.set(p.ruc.trim().toLowerCase(), p)
        proveedoresCache.set(p.nombre.trim().toLowerCase(), p)
      })
      const productosPorCodigo = new Map(productos.map(p => [p.codigo_principal.toUpperCase(), p]))
      const batch = writeBatch(firestore)
      let creados = 0
      let actualizados = 0

      for (const item of items) {
        const categoria = await asegurarCategoria(item.categoria_nombre, categoriasCache)
        const proveedor = await asegurarProveedor(item, proveedoresCache)
        const existing = productosPorCodigo.get(item.codigo_principal)
        const ref = existing
          ? doc(firestore, 'companies', companyId, 'productos', existing.id)
          : doc(collection(firestore, 'companies', companyId, 'productos'))

        batch.set(ref, {
          codigo_principal: item.codigo_principal,
          codigo_auxiliar: item.codigo_auxiliar || null,
          nombre: item.nombre,
          categoria_id: categoria.id,
          categoria_nombre: categoria.nombre,
          proveedor_ids: proveedor ? [proveedor.id] : [],
          proveedor_nombres: proveedor ? [proveedor.nombre] : [],
          proveedor_rucs: proveedor?.ruc ? [proveedor.ruc] : [],
          proveedor_principal_id: proveedor?.id || null,
          proveedor_principal_nombre: proveedor?.nombre || null,
          unidad_medida: item.unidad_medida,
          cantidad: Math.max(0, item.cantidad),
          precio_unitario: item.precio_unitario,
          info_adicional: item.info_adicional || null,
          tarifa_iva: item.tarifa_iva,
          aplica_iva_turismo: false,
          aplica_ice: false,
          codigo_ice: null,
          created_at: existing?.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { merge: true })

        if (existing) actualizados += 1
        else creados += 1
      }

      await batch.commit()
      flash(`Importacion completada: ${creados} creados, ${actualizados} actualizados.`)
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
                      {Number(p.cantidad ?? 0).toLocaleString('es-EC', { maximumFractionDigits: 4 })}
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

        {!loading && lista.length > 0 && (
          <div className="flex items-center justify-between border-t border-gray-100 bg-blue-600 px-4 py-2.5">
            <span className="text-xs font-medium text-white">{lista.length} resultado{lista.length !== 1 ? 's' : ''}</span>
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

      {modalImportar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
          <div className="flex max-h-[calc(100vh-16px)] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl sm:max-h-[90vh]">
            <div className="shrink-0 border-b border-gray-100 px-4 py-4 sm:px-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-gray-900">Carga masiva de productos y servicios</h2>
                <button onClick={() => setModalImportar(false)}
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <p className="mt-1 text-sm text-gray-500">
                Sube un Excel o XML. Si el proveedor no existe, se crea como proveedor activo con los datos del archivo.
              </p>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                <p className="font-semibold">Formato esperado</p>
                <p className="mt-1">
                  Columnas Excel o etiquetas XML: codigo_principal, codigo_auxiliar, nombre, categoria,
                  unidad_medida, cantidad, precio_unitario, tarifa_iva, proveedor_ruc, proveedor_nombre,
                  proveedor_email, proveedor_telefono, info_adicional.
                </p>
                <div className="mt-3 overflow-x-auto rounded-lg border border-blue-100 bg-white">
                  <table className="w-full text-xs">
                    <thead className="bg-blue-100 text-blue-900">
                      <tr>
                        <th className="px-3 py-2 text-left">Campo</th>
                        <th className="px-3 py-2 text-left">Obligatorio</th>
                        <th className="px-3 py-2 text-left">Ejemplo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-50">
                      {[
                        ['codigo_principal', 'Si', 'JAM-001'],
                        ['nombre', 'Si', 'Flor de jamaica'],
                        ['categoria', 'No', 'Insumos'],
                        ['unidad_medida', 'No', 'gramos'],
                        ['cantidad', 'No', '25'],
                        ['precio_unitario', 'No', '5.00'],
                        ['tarifa_iva', 'No', '15'],
                        ['proveedor_ruc', 'No', '1790012345001'],
                        ['proveedor_nombre', 'No', 'Proveedor Andino'],
                      ].map(([campo, obligatorio, ejemplo]) => (
                        <tr key={campo}>
                          <td className="px-3 py-2 font-mono">{campo}</td>
                          <td className="px-3 py-2">{obligatorio}</td>
                          <td className="px-3 py-2">{ejemplo}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Archivo Excel o XML
                </label>
                <input
                  type="file"
                  accept=".xlsx,.xls,.xml"
                  onChange={e => setImportFile(e.target.files?.[0] || null)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm file:mr-4 file:rounded-md file:border-0 file:bg-green-600 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white hover:file:bg-green-700"
                />
                {importFile && (
                  <p className="mt-2 text-xs text-gray-500">
                    Archivo seleccionado: <span className="font-medium">{importFile.name}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="shrink-0 border-t border-gray-100 px-4 py-4 sm:px-6">
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setModalImportar(false)}>Cancelar</Button>
                <Button onClick={importarLote} disabled={!importFile || importando}
                  className="w-full bg-blue-600 text-white hover:bg-blue-700 sm:w-auto sm:min-w-[150px]">
                  {importando
                    ? <><RefreshCw className="mr-2 h-4 w-4 animate-spin" />Importando...</>
                    : <><Upload className="mr-2 h-4 w-4" />Importar</>}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
          <div className="flex max-h-[calc(100vh-16px)] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl sm:max-h-[90vh]">
            <div className="shrink-0 border-b border-gray-100 px-4 py-4 sm:px-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-gray-900">
                  {editando ? '✏️ Editar producto' : '+ Nuevo producto'}
                </h2>
                <button onClick={() => setModal(false)}
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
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
                  <input value={form.codigo_principal} maxLength={25} autoFocus
                    onChange={e => f('codigo_principal', e.target.value)}
                    placeholder="MÁX. 25 CARACTERES"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono uppercase outline-none placeholder:normal-case placeholder:text-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                    Código auxiliar
                  </label>
                  <input value={form.codigo_auxiliar} maxLength={25}
                    onChange={e => f('codigo_auxiliar', e.target.value)}
                    placeholder="MÁX. 25 CARACTERES"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono uppercase outline-none placeholder:normal-case placeholder:text-gray-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Nombre <span className="text-red-500">*</span>
                </label>
                <input value={form.nombre} onChange={e => f('nombre', e.target.value)}
                  placeholder="Nombre del producto o servicio"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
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
                      onChange={e => {
                        seleccionarImagenProducto(e.target.files?.[0] || null)
                        e.currentTarget.value = ''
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
                  onChange={e => f('categoria_id', e.target.value)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">Seleccione</option>
                  {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Proveedor principal
                </label>
                <select
                  value={form.proveedor_principal_id}
                  onChange={e => f('proveedor_principal_id', e.target.value)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                >
                  <option value="">Sin proveedor asociado</option>
                  {proveedores.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}{p.ruc ? ` - ${p.ruc}` : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-gray-500">
                  Esta relación permite encontrar a qué proveedor pedir este producto.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Unidad de medida base <span className="text-red-500">*</span>
                </label>
                <select
                  value={form.unidad_medida}
                  onChange={e => f('unidad_medida', e.target.value)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                >
                  {UNIT_OPTIONS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                </select>
                <p className="mt-1 text-xs text-gray-500">
                  El precio unitario del producto se interpretará en esta unidad.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Cantidad en inventario
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  value={form.cantidad}
                  onChange={e => f('cantidad', e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Stock disponible medido en la unidad base seleccionada.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Precio unitario <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-400">$</span>
                  <input type="number" min="0" step="0.01" value={form.precio_unitario}
                    onChange={e => f('precio_unitario', e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-gray-300 py-2 pl-7 pr-3 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Información adicional
                </label>
                <input value={form.info_adicional} onChange={e => f('info_adicional', e.target.value)}
                  placeholder="Descripción adicional opcional"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Tarifa IVA <span className="text-red-500">*</span>
                </label>
                <select value={form.tarifa_iva} onChange={e => f('tarifa_iva', e.target.value)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500">
                  <option value="">Seleccione</option>
                  {TARIFAS_IVA.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
                </select>
              </div>

              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 p-3 transition-colors hover:bg-gray-50">
                <input type="checkbox" checked={form.aplica_iva_turismo}
                  onChange={e => f('aplica_iva_turismo', e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                <span className="text-sm font-medium text-gray-700">Aplica tarifa IVA turismo</span>
              </label>

              <div className="overflow-hidden rounded-xl border border-gray-200">
                <label className="flex cursor-pointer items-center gap-3 p-3 transition-colors hover:bg-gray-50">
                  <input type="checkbox" checked={form.aplica_ice}
                    onChange={e => f('aplica_ice', e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                  <span className="text-sm font-medium text-gray-700">Aplica ICE</span>
                </label>

                {form.aplica_ice && (
                  <div className="space-y-2 border-t border-gray-200 p-3">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-gray-600">
                      Código y descripción ICE
                    </label>
                    <input value={iceSearch} onChange={e => setIceSearch(e.target.value)}
                      placeholder="Buscar código ICE..."
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
                    <select value={form.codigo_ice} onChange={e => f('codigo_ice', e.target.value)}
                      size={5}
                      className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500">
                      {iceFiltered.map(c => (
                        <option key={c.v} value={c.v}>{c.l}</option>
                      ))}
                    </select>
                    {form.codigo_ice && (
                      <p className="text-xs font-medium text-blue-600">
                        Seleccionado: {CODIGOS_ICE.find(c => c.v === form.codigo_ice)?.l}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="shrink-0 border-t border-gray-100 px-4 py-4 sm:px-6">
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setModal(false)}>Cancelar</Button>
                <Button onClick={guardar} disabled={guardando}
                  className="w-full bg-blue-600 text-white hover:bg-blue-700 sm:w-auto sm:min-w-[120px]">
                  {guardando
                    ? <><RefreshCw className="mr-2 h-4 w-4 animate-spin" />Guardando...</>
                    : editando ? '✓ Actualizar' : '✓ Guardar'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalCategoria && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
          <div className="flex max-h-[calc(100vh-16px)] w-full max-w-md flex-col rounded-2xl bg-white shadow-xl sm:max-h-[90vh]">
            <div className="shrink-0 border-b border-gray-100 px-4 py-4 sm:px-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-gray-900">
                  {categoriaEditando ? 'Editar categoría' : '+ Nueva categoría'}
                </h2>
                <button onClick={() => { setModalCategoria(false); setCategoriaEditando(null) }}
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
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
                  onChange={e => setCategoryForm(p => ({ ...p, nombre: e.target.value }))}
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
                  onChange={e => setCategoryForm(p => ({ ...p, descripcion: e.target.value }))}
                  placeholder="Descripción opcional"
                  rows={4}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="shrink-0 border-t border-gray-100 px-4 py-4 sm:px-6">
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => { setModalCategoria(false); setCategoriaEditando(null) }}>Cancelar</Button>
                <Button
                  onClick={guardarCategoria}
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
                    const usos = productos.filter(p => p.categoria_id === categoria.id).length
                    return (
                      <div key={categoria.id} className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-gray-800">{categoria.nombre}</p>
                          <p className="text-xs text-gray-500">{usos} producto{usos !== 1 ? 's' : ''}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => abrirEditarCategoria(categoria)}
                            className="rounded-lg p-1.5 text-blue-600 hover:bg-blue-50"
                            title="Editar categoría"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCategoriaElim(categoria)}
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
      )}

      {confirmCategoriaElim && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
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
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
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
