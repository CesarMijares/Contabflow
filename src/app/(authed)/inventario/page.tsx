'use client'
// src/app/(authed)/inventario/page.tsx

import { useState, useEffect, useCallback } from 'react'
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
  Package, AlertCircle, CheckCircle2, X, RefreshCw,
} from 'lucide-react'

// ─── Constantes SRI ───────────────────────────────────────────────
const TARIFAS_IVA = [
  { v: '0',    l: '0%' },
  { v: '5',    l: '5%' },
  { v: '15',   l: '15%' },
  { v: 'NOO',  l: 'NO OBJETO IMPUESTO' },
  { v: 'EXE',  l: 'EXENTO IVA' },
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

// ─── Tipos ────────────────────────────────────────────────────────
type Producto = {
  id:                   string
  codigo_principal:     string
  codigo_auxiliar?:     string
  nombre:               string
  precio_unitario:      number
  info_adicional?:      string
  tarifa_iva:           string
  aplica_iva_turismo:   boolean
  aplica_ice:           boolean
  codigo_ice?:          string
  created_at:           string
  updated_at?:          string
}

const DEFAULT_FORM = {
  codigo_principal:   '',
  codigo_auxiliar:    '',
  nombre:             '',
  precio_unitario:    0,
  info_adicional:     '',
  tarifa_iva:         '',
  aplica_iva_turismo: false,
  aplica_ice:         false,
  codigo_ice:         '3000',
}

const PER_PAGE = 10

// ─── Componente ───────────────────────────────────────────────────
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
  const [iceSearch, setIceSearch]     = useState('')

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

  function abrirNuevo() {
    setEditando(null); setForm({ ...DEFAULT_FORM }); setIceSearch(''); setModal(true)
  }
  function abrirEditar(p: Producto) {
    setEditando(p)
    setForm({
      codigo_principal:   p.codigo_principal,
      codigo_auxiliar:    p.codigo_auxiliar || '',
      nombre:             p.nombre,
      precio_unitario:    p.precio_unitario,
      info_adicional:     p.info_adicional || '',
      tarifa_iva:         p.tarifa_iva || '',
      aplica_iva_turismo: p.aplica_iva_turismo || false,
      aplica_ice:         p.aplica_ice || false,
      codigo_ice:         p.codigo_ice || '3000',
    })
    setIceSearch(''); setModal(true)
  }

  async function guardar() {
    if (!form.codigo_principal.trim()) { flash('El código principal es requerido', false); return }
    if (!form.nombre.trim())           { flash('El nombre es requerido', false); return }
    if (!form.tarifa_iva)              { flash('Selecciona la tarifa IVA', false); return }
    if (!firestore || !companyId) return
    setGuardando(true)
    try {
      const data: any = {
        codigo_principal:   form.codigo_principal.trim().toUpperCase().slice(0, 25),
        codigo_auxiliar:    form.codigo_auxiliar.trim().slice(0, 25) || null,
        nombre:             form.nombre.trim(),
        precio_unitario:    Number(form.precio_unitario) || 0,
        info_adicional:     form.info_adicional.trim() || null,
        tarifa_iva:         form.tarifa_iva,
        aplica_iva_turismo: form.aplica_iva_turismo,
        aplica_ice:         form.aplica_ice,
        codigo_ice:         form.aplica_ice ? form.codigo_ice : null,
        updated_at:         new Date().toISOString(),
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

  async function eliminarUno(p: Producto) {
    if (!firestore || !companyId) return
    try {
      await deleteDoc(doc(firestore, 'companies', companyId, 'productos', p.id))
      flash('Producto eliminado')
      setConfirmElim(null); setElimTarget(null); cargar()
    } catch { flash('Error al eliminar', false) }
  }

  async function eliminarTodos() {
    if (!firestore || !companyId) return
    try {
      const batch = writeBatch(firestore)
      productos.forEach(p => batch.delete(doc(firestore, 'companies', companyId, 'productos', p.id)))
      await batch.commit()
      flash('Todos los productos eliminados')
      setConfirmElim(null); cargar()
    } catch { flash('Error al eliminar', false) }
  }

  function descargarCSV() {
    const header = 'Código Principal,Código Auxiliar,Nombre,Precio,Tarifa IVA,ICE'
    const rows   = productos.map(p =>
      `${p.codigo_principal},${p.codigo_auxiliar || ''},${p.nombre},${p.precio_unitario},${p.tarifa_iva},${p.aplica_ice ? p.codigo_ice : 'No'}`
    )
    const csv  = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a'); a.href = url
    a.download = `productos_${new Date().toISOString().split('T')[0]}.csv`
    a.click(); URL.revokeObjectURL(url)
  }

  const iceFiltered = iceSearch
    ? CODIGOS_ICE.filter(c => c.l.toLowerCase().includes(iceSearch.toLowerCase()))
    : CODIGOS_ICE

  const f = (k: string, v: any) => setForm(p => ({ ...p, [k]: v }))

  return (
    <div className="p-6">
      <div className="flex items-center justify-between flex-wrap gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-3">
            <Package className="h-7 w-7 text-blue-600" />
            Productos y servicios
          </h1>
          <p className="text-sm text-gray-500 mt-1">{productos.length} productos registrados</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={descargarCSV} className="gap-2">
            <Download className="h-4 w-4" />Descargar reporte
          </Button>
          <Button size="sm" variant="destructive" onClick={() => setConfirmElim('todos')}
            disabled={productos.length === 0} className="gap-2">
            <Trash2 className="h-4 w-4" />Eliminar todos
          </Button>
          <Button size="sm" onClick={abrirNuevo}
            className="gap-2 bg-blue-600 hover:bg-blue-700 text-white">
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

      {/* Búsqueda */}
      <div className="rounded-xl border border-gray-200 bg-white p-4 mb-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Código</label>
            <input value={busqCodigo} onChange={e => setBusqCodigo(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && buscar()}
              placeholder="Buscar por código..."
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Nombre</label>
            <input value={busqNombre} onChange={e => setBusqNombre(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && buscar()}
              placeholder="Buscar por nombre..."
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
          </div>
        </div>
        <div className="flex gap-2 justify-end">
          {busqActiva && (
            <Button variant="outline" size="sm" onClick={limpiar} className="gap-2">
              <X className="h-4 w-4" />Limpiar
            </Button>
          )}
          <Button size="sm" onClick={buscar} className="gap-2 bg-blue-600 hover:bg-blue-700 text-white">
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
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Código principal</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Código auxiliar</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide">Nombre</th>
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">Precio</th>
                <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide">IVA</th>
                <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i}>{[...Array(6)].map((_, j) => (
                    <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full" /></td>
                  ))}</tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <Package className="h-10 w-10 text-gray-300 mx-auto mb-3" />
                    <p className="text-sm font-medium text-gray-500">
                      {busqActiva ? 'No se encontraron resultados' : 'No hay productos registrados'}
                    </p>
                  </td>
                </tr>
              ) : (
                paginated.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-700">{p.codigo_principal}</td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-500">{p.codigo_auxiliar || '—'}</td>
                    <td className="px-4 py-3 font-medium text-gray-900 max-w-xs">
                      <div className="truncate">{p.nombre}</div>
                      {p.info_adicional && <div className="text-xs text-gray-400 truncate">{p.info_adicional}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-gray-900">
                      $ {Number(p.precio_unitario).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-semibold">
                        {p.tarifa_iva}%
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-2">
                        <button onClick={() => abrirEditar(p)}
                          className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-600 transition-colors">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button onClick={() => { setElimTarget(p); setConfirmElim('uno') }}
                          className="p-1.5 rounded-lg hover:bg-red-50 text-red-500 transition-colors">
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
          <div className="border-t border-gray-100 bg-blue-600 px-4 py-2.5 flex items-center justify-between">
            <span className="text-xs text-white font-medium">{lista.length} resultado{lista.length !== 1 ? 's' : ''}</span>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(1)} disabled={page === 1}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500">⏮</button>
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500">◀</button>
              <span className="text-xs text-white px-3 font-medium">{page} de {totalPages}</span>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500">▶</button>
              <button onClick={() => setPage(totalPages)} disabled={page === totalPages}
                className="p-1 rounded text-white disabled:opacity-40 hover:bg-blue-500">⏭</button>
            </div>
          </div>
        )}
      </div>

      {/* ══ MODAL CREAR/EDITAR ══ */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 shrink-0">
              <h2 className="text-base font-bold text-gray-900">
                {editando ? '✏️ Editar producto' : '+ Nuevo producto'}
              </h2>
              <button onClick={() => setModal(false)}
                className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">

              {/* Códigos */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                    Código principal <span className="text-red-500">*</span>
                  </label>
                  <input value={form.codigo_principal} maxLength={25} autoFocus
                    onChange={e => f('codigo_principal', e.target.value)}
                    placeholder="MÁX. 25 CARACTERES"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 uppercase placeholder:normal-case placeholder:text-gray-400" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                    Código auxiliar
                  </label>
                  <input value={form.codigo_auxiliar} maxLength={25}
                    onChange={e => f('codigo_auxiliar', e.target.value)}
                    placeholder="MÁX. 25 CARACTERES"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 uppercase placeholder:normal-case placeholder:text-gray-400" />
                </div>
              </div>

              {/* Nombre */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                  Nombre <span className="text-red-500">*</span>
                </label>
                <input value={form.nombre} onChange={e => f('nombre', e.target.value)}
                  placeholder="Nombre del producto o servicio"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
              </div>

              {/* Precio */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                  Precio unitario <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 font-medium">$</span>
                  <input type="number" min="0" step="0.01" value={form.precio_unitario}
                    onChange={e => f('precio_unitario', e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-gray-300 pl-7 pr-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
                </div>
              </div>

              {/* Info adicional */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                  Información adicional
                </label>
                <input value={form.info_adicional} onChange={e => f('info_adicional', e.target.value)}
                  placeholder="Descripción adicional opcional"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
              </div>

              {/* Tarifa IVA */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">
                  Tarifa IVA <span className="text-red-500">*</span>
                </label>
                <select value={form.tarifa_iva} onChange={e => f('tarifa_iva', e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 bg-white">
                  <option value="">Seleccione</option>
                  {TARIFAS_IVA.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
                </select>
              </div>

              {/* Aplica IVA turismo */}
              <label className="flex items-center gap-3 p-3 rounded-xl border border-gray-200 hover:bg-gray-50 cursor-pointer transition-colors">
                <input type="checkbox" checked={form.aplica_iva_turismo}
                  onChange={e => f('aplica_iva_turismo', e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                <span className="text-sm font-medium text-gray-700">Aplica tarifa IVA turismo</span>
              </label>

              {/* ICE */}
              <div className="rounded-xl border border-gray-200 overflow-hidden">
                <label className="flex items-center gap-3 p-3 hover:bg-gray-50 cursor-pointer transition-colors">
                  <input type="checkbox" checked={form.aplica_ice}
                    onChange={e => f('aplica_ice', e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                  <span className="text-sm font-medium text-gray-700">Aplica ICE</span>
                </label>

                {form.aplica_ice && (
                  <div className="border-t border-gray-200 p-3 space-y-2">
                    <label className="block text-xs font-semibold text-gray-600 uppercase tracking-wide">
                      Código y descripción ICE
                    </label>
                    <input value={iceSearch} onChange={e => setIceSearch(e.target.value)}
                      placeholder="Buscar código ICE..."
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500" />
                    <select value={form.codigo_ice} onChange={e => f('codigo_ice', e.target.value)}
                      size={5}
                      className="w-full rounded-lg border border-gray-300 px-2 py-1 text-xs outline-none focus:border-blue-500 bg-white">
                      {iceFiltered.map(c => (
                        <option key={c.v} value={c.v}>{c.l}</option>
                      ))}
                    </select>
                    {form.codigo_ice && (
                      <p className="text-xs text-blue-600 font-medium">
                        Seleccionado: {CODIGOS_ICE.find(c => c.v === form.codigo_ice)?.l}
                      </p>
                    )}
                  </div>
                )}
              </div>

            </div>

            <div className="flex justify-end gap-3 border-t border-gray-100 px-6 py-4 shrink-0">
              <Button variant="outline" onClick={() => setModal(false)}>Cancelar</Button>
              <Button onClick={guardar} disabled={guardando}
                className="bg-blue-600 hover:bg-blue-700 text-white min-w-[120px]">
                {guardando
                  ? <><RefreshCw className="h-4 w-4 mr-2 animate-spin" />Guardando...</>
                  : editando ? '✓ Actualizar' : '✓ Guardar'}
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
                ? `Se eliminarán ${productos.length} productos permanentemente.`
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
