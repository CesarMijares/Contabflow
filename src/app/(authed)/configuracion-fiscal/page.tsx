'use client'
// src/app/(authed)/configuracion-fiscal/page.tsx

import { useState, useEffect, useRef } from 'react'
import Image from 'next/image'
import { useAuth } from '@/contexts/auth-context'
import { useFirebase } from '@/firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Upload, FileCheck, AlertCircle, CheckCircle2,
  Building2, Shield, Save, RefreshCw, Receipt, Scale,
  ShoppingCart,
} from 'lucide-react'
import { createAuditRecordClient } from '@/lib/audit-client'

// ─── Tipos ───────────────────────────────────────────────────────
type PerfilFirma = {
  tipo_firma:               'archivo' | 'token'
  certificado_url?:         string
  certificado_pathname?:    string
  certificado_nombre?:      string
  certificado_password?:    string
  fecha_vigencia?:          string
  propietario?:             string
  logo_url?:                string
  logo_pathname?:           string
  nombre_comercial?:        string
  ruc?:                     string
  razon_social?:            string
  direccion_matriz?:        string
  direccion_establecimiento?: string
  codigo_establecimiento?:  string
  punto_emision?:           string
  secuencial_actual?:       number
  ambiente:                 'pruebas' | 'produccion'
  updated_at?:              string
}

type Impuestos = {
  iva:                      number
  retencion_bienes:         number
  retencion_servicios:      number
  retencion_honorarios:     number
  impuesto_renta_sociedades:number
  isd:                      number
  ice_referencial:          number
  updated_at?:              string
}

type Obligaciones = {
  agente_retencion:         boolean
  contribuyente_especial:   boolean
  contribuyente_rimpe:      boolean
  negocio_popular:          boolean
  obligado_contabilidad:    boolean
  updated_at?:              string
}

type FacturacionFisicaConfig = {
  prefijo:                  string
  secuencial_actual:        number
  iva_porcentaje:           number
  descontar_inventario:     boolean
  consumidor_final_nombre:  string
  updated_at?:              string
}

const DEFAULT_FIRMA: PerfilFirma = {
  tipo_firma: 'archivo',
  ambiente: 'pruebas',
  nombre_comercial: '',
  direccion_matriz: '',
  direccion_establecimiento: '',
  codigo_establecimiento: '001',
  punto_emision: '001',
  secuencial_actual: 0,
}
const DEFAULT_IMPUESTOS: Impuestos = {
  iva: 15,
  retencion_bienes: 1.75,
  retencion_servicios: 2,
  retencion_honorarios: 10,
  impuesto_renta_sociedades: 25,
  isd: 5,
  ice_referencial: 0,
}
const DEFAULT_OBLIGACIONES: Obligaciones = {
  agente_retencion: false, contribuyente_especial: false,
  contribuyente_rimpe: false, negocio_popular: false,
  obligado_contabilidad: false,
}
const DEFAULT_FACTURACION_FISICA: FacturacionFisicaConfig = {
  prefijo: 'POS-001-001',
  secuencial_actual: 0,
  iva_porcentaje: 15,
  descontar_inventario: true,
  consumidor_final_nombre: 'Consumidor Final',
}

// ─── Componente principal ─────────────────────────────────────────
export default function ConfiguracionFiscalPage() {
  const { userProfile, user }  = useAuth()
  const { firestore } = useFirebase() as any
  const companyId              = userProfile?.activeCompanyId

  const [tab, setTab]          = useState<'firma' | 'impuestos' | 'obligaciones' | 'facturacion_fisica' | 'sri'>('firma')
  const [loading, setLoading]  = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg]          = useState<{ t: string; ok: boolean } | null>(null)

  const [firma, setFirma]            = useState<PerfilFirma>(DEFAULT_FIRMA)
  const [impuestos, setImpuestos]    = useState<Impuestos>(DEFAULT_IMPUESTOS)
  const [obligaciones, setObligaciones] = useState<Obligaciones>(DEFAULT_OBLIGACIONES)
  const [facturacionFisica, setFacturacionFisica] = useState<FacturacionFisicaConfig>(DEFAULT_FACTURACION_FISICA)

  const [uploadingP12, setUploadingP12]   = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null)
  const p12Ref  = useRef<HTMLInputElement>(null)
  const logoRef = useRef<HTMLInputElement>(null)

  // ── Cargar desde Firestore ──
  useEffect(() => {
    if (!firestore || !companyId) return
    const cargar = async () => {
      try {
        const [snapCompany, snapFirmaConfig, snapImpConfig, snapOblConfig, snapFactFisicaConfig] = await Promise.all([
          getDoc(doc(firestore, 'companies', companyId)),
          getDoc(doc(firestore, 'companies', companyId, 'config', 'perfil_firma')),
          getDoc(doc(firestore, 'companies', companyId, 'config', 'impuestos')),
          getDoc(doc(firestore, 'companies', companyId, 'config', 'obligaciones')),
          getDoc(doc(firestore, 'companies', companyId, 'config', 'facturacion_fisica')),
        ])
        const companyData = snapCompany.exists() ? snapCompany.data() : {}
        if (snapFirmaConfig.exists()) {
          const firmaData = snapFirmaConfig.data() as PerfilFirma
          setFirma({
            ...DEFAULT_FIRMA,
            nombre_comercial: companyData.name || '',
            razon_social: companyData.legalName || companyData.name || '',
            ...firmaData,
            ruc: firmaData.ruc || companyData.ruc || '',
          })
        } else {
          setFirma({
            ...DEFAULT_FIRMA,
            nombre_comercial: companyData.name || '',
            razon_social: companyData.legalName || companyData.name || '',
            ruc: companyData.ruc || '',
          })
        }
        if (snapImpConfig.exists()) setImpuestos({ ...DEFAULT_IMPUESTOS, ...snapImpConfig.data() as Impuestos })
        if (snapOblConfig.exists()) setObligaciones({ ...DEFAULT_OBLIGACIONES, ...snapOblConfig.data() as Obligaciones })
        if (snapFactFisicaConfig.exists()) {
          setFacturacionFisica({
            ...DEFAULT_FACTURACION_FISICA,
            ...snapFactFisicaConfig.data() as FacturacionFisicaConfig,
          })
        }
      } finally { setLoading(false) }
    }
    cargar()
  }, [firestore, companyId])

  useEffect(() => {
    let revokedUrl: string | null = null

    const cargarLogoPrivado = async () => {
      if (!firma.logo_pathname || !companyId || !user) {
        setLogoPreviewUrl(null)
        return
      }

      try {
        const token = await user.getIdToken()
        const response = await fetch(
          `/api/blob/file?companyId=${encodeURIComponent(companyId)}&pathname=${encodeURIComponent(firma.logo_pathname)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        )
        if (!response.ok) {
          setLogoPreviewUrl(null)
          return
        }

        const blob = await response.blob()
        revokedUrl = URL.createObjectURL(blob)
        setLogoPreviewUrl(revokedUrl)
      } catch {
        setLogoPreviewUrl(null)
      }
    }

    void cargarLogoPrivado()

    return () => {
      if (revokedUrl) URL.revokeObjectURL(revokedUrl)
    }
  }, [companyId, firma.logo_pathname, user])

  function flash(t: string, ok = true) {
    setMsg({ t, ok })
    setTimeout(() => setMsg(null), 4000)
  }

  // ── Subir .p12 ──
  async function subirP12(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !companyId || !user) return
    if (!file.name.endsWith('.p12') && !file.name.endsWith('.pfx')) {
      flash('El certificado debe ser .p12 o .pfx', false); return
    }
    setUploadingP12(true)
    try {
      const token = await user.getIdToken()
      const formData = new FormData()
      formData.append('file', file)
      formData.append('companyId', companyId)
      formData.append('scope', 'fiscal-certificate')

      const uploadResponse = await fetch('/api/blob/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      })

      if (!uploadResponse.ok) {
        throw new Error('No se pudo cargar el certificado')
      }

      const uploadResult = await uploadResponse.json()
      const pathname = String(uploadResult.pathname || '')
      const downloadPath = String(uploadResult.downloadPath || '')
      // Leer metadata
      try {
        const resp = await fetch('/api/sri/leer-certificado', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pathname, companyId }),
        })
        if (resp.ok) {
          const data = await resp.json()
          setFirma(p => ({
            ...p,
            certificado_url: downloadPath,
            certificado_pathname: pathname,
            certificado_nombre: file.name,
            fecha_vigencia: data.fecha_vigencia, propietario: data.propietario,
          }))
        } else {
          setFirma(p => ({
            ...p,
            certificado_url: downloadPath,
            certificado_pathname: pathname,
            certificado_nombre: file.name,
          }))
        }
      } catch {
        setFirma(p => ({
          ...p,
          certificado_url: downloadPath,
          certificado_pathname: pathname,
          certificado_nombre: file.name,
        }))
      }
      flash('Certificado cargado ✓')
    } catch { flash('Error al subir el certificado', false) }
    finally { setUploadingP12(false) }
  }

  // ── Subir logo ──
  async function subirLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !companyId || !user) return
    if (file.size > 100 * 1024) { flash('El logo debe ser menor a 100 KB', false); return }
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      flash('El logo debe ser JPG o PNG', false); return
    }
    setUploadingLogo(true)
    try {
      const token = await user.getIdToken()
      const formData = new FormData()
      formData.append('file', file)
      formData.append('companyId', companyId)
      formData.append('scope', 'company-logo')

      const uploadResponse = await fetch('/api/blob/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      })

      if (!uploadResponse.ok) {
        throw new Error('No se pudo cargar el logo')
      }

      const uploadResult = await uploadResponse.json()
      const pathname = String(uploadResult.pathname || '')
      const downloadPath = String(uploadResult.downloadPath || '')
      const localPreview = URL.createObjectURL(file)

      setLogoPreviewUrl(current => {
        if (current?.startsWith('blob:')) {
          URL.revokeObjectURL(current)
        }
        return localPreview
      })
      setFirma(p => ({ ...p, logo_url: downloadPath, logo_pathname: pathname }))
      flash('Logo subido ✓')
    } catch { flash('Error al subir el logo', false) }
    finally { setUploadingLogo(false) }
  }

  // ── Guardar ──
  async function guardar() {
    if (!firestore || !companyId) return
    setGuardando(true)
    try {
      const ts = new Date().toISOString()
      if (tab === 'firma') {
        if (firma.ruc && !/^\d{13}$/.test(firma.ruc)) {
          throw new Error('El RUC del emisor debe tener 13 digitos numericos.')
        }

        await setDoc(doc(firestore, 'companies', companyId, 'config', 'perfil_firma'),
          { ...firma, companyId, updated_at: ts, updatedBy: user?.uid ?? null }, { merge: true })

        try {
          await setDoc(doc(firestore, 'companies', companyId), {
            ruc: firma.ruc || '',
            legalName: firma.razon_social || '',
            name: firma.nombre_comercial || firma.razon_social || '',
            direccion: firma.direccion_matriz || '',
            sriIssuer: {
              ruc: firma.ruc || '',
              razon_social: firma.razon_social || '',
              nombre_comercial: firma.nombre_comercial || '',
              direccion_matriz: firma.direccion_matriz || '',
              direccion_establecimiento: firma.direccion_establecimiento || '',
              codigo_establecimiento: firma.codigo_establecimiento || '001',
              punto_emision: firma.punto_emision || '001',
              secuencial_actual: firma.secuencial_actual ?? 0,
              ambiente: firma.ambiente,
            },
            updatedAt: ts,
          }, { merge: true })
        } catch (companySyncError) {
          console.warn('No se pudo sincronizar datos SRI al documento de empresa:', companySyncError)
        }

        await createAuditRecordClient({
          firestore,
          companyId,
          user: user!,
          profile: userProfile,
          action: 'CONFIGURAR',
          module: 'Configuración Fiscal',
          description: `Actualizó firma electrónica y datos del emisor en ambiente ${firma.ambiente}.`,
        })
      } else if (tab === 'impuestos') {
        await setDoc(doc(firestore, 'companies', companyId, 'config', 'impuestos'),
          { ...impuestos, updated_at: ts }, { merge: true })
        await createAuditRecordClient({
          firestore,
          companyId,
          user: user!,
          profile: userProfile,
          action: 'CONFIGURAR',
          module: 'Configuración Fiscal',
          description: `Actualizó impuestos. IVA configurado en ${impuestos.iva}%.`,
        })
      } else if (tab === 'facturacion_fisica') {
        await setDoc(doc(firestore, 'companies', companyId, 'config', 'facturacion_fisica'),
          { ...facturacionFisica, updated_at: ts }, { merge: true })
        await createAuditRecordClient({
          firestore,
          companyId,
          user: user!,
          profile: userProfile,
          action: 'CONFIGURAR',
          module: 'Configuración Fiscal',
          description: `Actualizó configuración de facturación física/POS con prefijo ${facturacionFisica.prefijo}.`,
        })
      } else {
        await setDoc(doc(firestore, 'companies', companyId, 'config', 'obligaciones'),
          { ...obligaciones, updated_at: ts }, { merge: true })
        await createAuditRecordClient({
          firestore,
          companyId,
          user: user!,
          profile: userProfile,
          action: 'CONFIGURAR',
          module: 'Configuración Fiscal',
          description: 'Actualizó obligaciones tributarias de la empresa.',
        })
      }
      flash('Cambios guardados ✓')
    } catch (error) {
      console.error('Error guardando configuracion fiscal:', error)
      flash(error instanceof Error ? error.message : 'Error al guardar', false)
    }
    finally { setGuardando(false) }
  }

  const vigenciaOk = firma.fecha_vigencia
    ? new Date(firma.fecha_vigencia) > new Date()
    : false

  const TABS = [
    { k: 'firma',        l: 'Firma electrónica', icon: Shield },
    { k: 'impuestos',    l: 'Impuestos',         icon: Receipt },
    { k: 'obligaciones', l: 'Obligaciones',      icon: Scale },
    { k: 'facturacion_fisica', l: 'POS / Fact. física', icon: ShoppingCart },
    { k: 'sri',          l: 'Guía SRI',          icon: FileCheck },
  ] as const

  return (
    <div className="p-6 max-w-3xl mx-auto">

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Configuración fiscal</h1>
        <p className="text-sm text-gray-500 mt-1">
          Certificado digital, impuestos y obligaciones tributarias SRI Ecuador
        </p>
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
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-6">
        {TABS.map(({ k, l, icon: Icon }) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ${
              tab === k
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span className="hidden sm:inline">{l}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
        </div>
      ) : (
        <div className="space-y-5">

          {/* ══ TAB: FIRMA ══ */}
          {tab === 'firma' && <>

            {/* Ambiente */}
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-4">
                Ambiente SRI
              </h2>
              <div className="grid grid-cols-2 gap-3">
                {(['pruebas', 'produccion'] as const).map(amb => (
                  <button
                    key={amb}
                    onClick={() => setFirma(p => ({ ...p, ambiente: amb }))}
                    className={`rounded-xl border-2 p-4 text-left transition-all ${
                      firma.ambiente === amb
                        ? amb === 'produccion'
                          ? 'border-green-500 bg-green-50'
                          : 'border-blue-500 bg-blue-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <p className={`text-sm font-semibold ${
                      firma.ambiente === amb
                        ? amb === 'produccion' ? 'text-green-800' : 'text-blue-800'
                        : 'text-gray-700'
                    }`}>
                      {amb === 'pruebas' ? '🧪 Pruebas' : '🚀 Producción'}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {amb === 'pruebas' ? 'Sin validez fiscal · desarrollo' : 'Comprobantes válidos SRI'}
                    </p>
                  </button>
                ))}
              </div>
              {firma.ambiente === 'produccion' && (
                <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  En producción los comprobantes tienen validez fiscal ante el SRI.
                </div>
              )}
            </div>

            {/* Logo */}
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-4">
                Logo emisor
              </h2>
              <p className="text-xs text-gray-400 mb-4">
                Máx. 100 KB · JPG o PNG · 200×200 px · Aparece en el RIDE del comprobante
              </p>
              <div className="flex items-center gap-4">
                {logoPreviewUrl || firma.logo_url ? (
                  <Image
                    src={logoPreviewUrl || firma.logo_url || ''}
                    alt="Logo"
                    width={64}
                    height={64}
                    unoptimized
                    className="h-16 w-16 rounded-xl object-contain border border-gray-200"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center bg-gray-50">
                    <Building2 className="h-6 w-6 text-gray-300" />
                  </div>
                )}
                <div className="space-y-1">
                  <Button variant="outline" size="sm"
                    onClick={() => logoRef.current?.click()}
                    disabled={uploadingLogo}>
                    {uploadingLogo
                      ? <><RefreshCw className="h-3.5 w-3.5 mr-2 animate-spin" />Subiendo...</>
                      : <><Upload className="h-3.5 w-3.5 mr-2" />Buscar archivo</>}
                  </Button>
                  {(logoPreviewUrl || firma.logo_pathname || firma.logo_url) && (
                    <p className="text-xs text-green-600 flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" />Logo cargado
                    </p>
                  )}
                </div>
              </div>
              <input ref={logoRef} type="file" accept=".jpg,.jpeg,.png" className="hidden" onChange={subirLogo} />
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-4">
                Datos del emisor SRI
              </h2>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    RUC
                  </label>
                  <input
                    value={firma.ruc || ''}
                    maxLength={13}
                    onChange={e => setFirma(p => ({ ...p, ruc: e.target.value.replace(/\D/g, '').slice(0, 13) }))}
                    placeholder="13 digitos del RUC"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    Razon social
                  </label>
                  <input
                    value={firma.razon_social || ''}
                    onChange={e => setFirma(p => ({ ...p, razon_social: e.target.value }))}
                    placeholder="Razon social del emisor"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    Nombre comercial
                  </label>
                  <input
                    value={firma.nombre_comercial || ''}
                    onChange={e => setFirma(p => ({ ...p, nombre_comercial: e.target.value }))}
                    placeholder="Nombre comercial visible en el comprobante"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    Dirección matriz <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={firma.direccion_matriz || ''}
                    onChange={e => setFirma(p => ({ ...p, direccion_matriz: e.target.value }))}
                    placeholder="Dirección fiscal matriz"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    Dirección establecimiento <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={firma.direccion_establecimiento || ''}
                    onChange={e => setFirma(p => ({ ...p, direccion_establecimiento: e.target.value }))}
                    placeholder="Dirección del punto de emisión"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                      Estab. <span className="text-red-500">*</span>
                    </label>
                    <input
                      value={firma.codigo_establecimiento || '001'}
                      maxLength={3}
                      onChange={e => setFirma(p => ({ ...p, codigo_establecimiento: e.target.value.replace(/\D/g, '').slice(0, 3) }))}
                      placeholder="001"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                      Pto. Emi. <span className="text-red-500">*</span>
                    </label>
                    <input
                      value={firma.punto_emision || '001'}
                      maxLength={3}
                      onChange={e => setFirma(p => ({ ...p, punto_emision: e.target.value.replace(/\D/g, '').slice(0, 3) }))}
                      placeholder="001"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                      Sec. actual
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={firma.secuencial_actual ?? 0}
                      onChange={e => setFirma(p => ({ ...p, secuencial_actual: Number(e.target.value) || 0 }))}
                      placeholder="0"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-start gap-2 rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-xs text-blue-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                Estos datos se usan para construir el XML y la numeración del comprobante electrónico.
              </div>
            </div>

            {/* Certificado */}
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-4">
                Certificado digital
              </h2>

              {/* Tipo */}
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Tipo de firma <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['archivo', 'token'] as const).map(t => (
                    <button key={t}
                      onClick={() => setFirma(p => ({ ...p, tipo_firma: t }))}
                      className={`rounded-xl border-2 py-2.5 text-sm font-semibold transition-all ${
                        firma.tipo_firma === t
                          ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-gray-200 text-gray-500 hover:border-gray-300'
                      }`}>
                      {t === 'archivo' ? '📁 Archivo (.p12)' : '🔑 Token'}
                    </button>
                  ))}
                </div>
              </div>

              {firma.tipo_firma === 'archivo' && (
                <div className="space-y-4">
                  {/* Contraseña */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                      Contraseña del certificado <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="password"
                      value={firma.certificado_password || ''}
                      onChange={e => setFirma(p => ({ ...p, certificado_password: e.target.value }))}
                      placeholder="Contraseña del archivo .p12"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      Se usa para firmar · no se almacena en texto plano
                    </p>
                  </div>

                  {/* Upload zone */}
                  <div className={`rounded-xl border-2 border-dashed p-6 text-center transition-all ${
                    firma.certificado_pathname || firma.certificado_url
                      ? 'border-green-300 bg-green-50'
                      : 'border-gray-300 hover:border-blue-400'
                  }`}>
                    {firma.certificado_pathname || firma.certificado_url ? (
                      <>
                        <FileCheck className="h-8 w-8 text-green-600 mx-auto mb-2" />
                        <p className="text-sm font-semibold text-green-700">{firma.certificado_nombre}</p>
                        <p className="text-xs text-green-600 mb-3">Certificado cargado correctamente</p>
                      </>
                    ) : (
                      <>
                        <Upload className="h-8 w-8 text-gray-400 mx-auto mb-2" />
                        <p className="text-sm text-gray-500 mb-3">
                          Arrastra tu archivo .p12 aquí o
                        </p>
                      </>
                    )}
                    <Button variant="outline" size="sm"
                      onClick={() => p12Ref.current?.click()}
                      disabled={uploadingP12}>
                      {uploadingP12
                        ? <><RefreshCw className="h-3.5 w-3.5 mr-2 animate-spin" />Cargando...</>
                        : <><Upload className="h-3.5 w-3.5 mr-2" />
                          {firma.certificado_pathname || firma.certificado_url ? 'Cambiar certificado' : 'Cargar certificado'}</>}
                    </Button>
                    <input ref={p12Ref} type="file" accept=".p12,.pfx" className="hidden" onChange={subirP12} />
                  </div>

                  {/* Metadata */}
                  {(firma.fecha_vigencia || firma.propietario) && (
                    <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
                      {firma.fecha_vigencia && (
                        <div className="flex items-center justify-between px-4 py-3">
                          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Vigencia</span>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-mono font-medium">{firma.fecha_vigencia}</span>
                            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                              vigenciaOk
                                ? 'bg-green-100 text-green-700'
                                : 'bg-red-100 text-red-700'
                            }`}>
                              {vigenciaOk ? 'Vigente' : 'Vencido'}
                            </span>
                          </div>
                        </div>
                      )}
                      {firma.propietario && (
                        <div className="px-4 py-3">
                          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide block mb-1">Propietario</span>
                          <span className="text-xs text-gray-600 break-all font-mono">{firma.propietario}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {firma.tipo_firma === 'token' && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  La firma con token requiere configuración adicional en el servidor.
                </div>
              )}
            </div>
          </>}

          {/* ══ TAB: IMPUESTOS ══ */}
          {tab === 'impuestos' && (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-start gap-3 mb-5">
                <div className="h-10 w-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
                  <Receipt className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900">Impuestos</h2>
                  <p className="text-sm text-gray-500">Configura tasas base y porcentajes referenciales para Ecuador</p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {[
                  { key: 'iva', label: 'IVA', hint: 'Tarifa general vigente.', step: '1' },
                  { key: 'retencion_bienes', label: 'Retención IR bienes', hint: 'Referencial para compra de bienes.', step: '0.01' },
                  { key: 'retencion_servicios', label: 'Retención IR servicios', hint: 'Servicios generales o mano de obra.', step: '0.01' },
                  { key: 'retencion_honorarios', label: 'Retención IR honorarios', hint: 'Honorarios profesionales.', step: '0.01' },
                  { key: 'impuesto_renta_sociedades', label: 'Impuesto a la renta sociedades', hint: 'Tasa anual referencial.', step: '0.01' },
                  { key: 'isd', label: 'ISD', hint: 'Impuesto a la salida de divisas.', step: '0.01' },
                  { key: 'ice_referencial', label: 'ICE referencial', hint: 'Solo si tu giro usa bienes gravados.', step: '0.01' },
                ].map(({ key, label, hint, step }) => (
                  <div key={key} className="rounded-xl border border-gray-200 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">{label}</p>
                        <p className="text-xs text-gray-500 mt-0.5">{hint}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step={step}
                          value={Number((impuestos as any)[key] ?? 0)}
                          onChange={e => setImpuestos(p => ({ ...p, [key]: Number(e.target.value) || 0 }))}
                          className="w-24 rounded-lg border border-gray-300 px-3 py-2 text-sm text-center font-mono font-bold outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                        />
                        <span className="text-sm font-semibold text-gray-600">%</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-center gap-2 rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-xs text-blue-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                Usa estos porcentajes como referencia operativa. La parametrización fina de cada retención debe validarse con tu contador antes de automatizar asientos o formularios.
              </div>
            </div>
          )}

          {/* ══ TAB: OBLIGACIONES ══ */}
          {tab === 'obligaciones' && (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-start gap-3 mb-5">
                <div className="h-10 w-10 rounded-xl bg-purple-50 flex items-center justify-center shrink-0">
                  <Scale className="h-5 w-5 text-purple-600" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900">Otras obligaciones</h2>
                  <p className="text-sm text-gray-500">
                    Define tu régimen y obligaciones ante el SRI
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {[
                  { key: 'agente_retencion',       label: 'Agente de retención',         desc: 'Estás designado como agente de retención por el SRI' },
                  { key: 'contribuyente_especial',  label: 'Contribuyente especial',      desc: 'Estás calificado como contribuyente especial' },
                  { key: 'contribuyente_rimpe',     label: 'Contribuyente RIMPE',         desc: 'Régimen Simplificado para Microempresas y Emprendedores' },
                  { key: 'negocio_popular',         label: 'Negocio popular',             desc: 'Categoría dentro del régimen RIMPE' },
                  { key: 'obligado_contabilidad',   label: 'Obligado a llevar contabilidad', desc: 'Estás obligado a llevar contabilidad completa' },
                ].map(({ key, label, desc }) => (
                  <label key={key}
                    className="flex items-center justify-between p-4 rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors cursor-pointer">
                    <div>
                      <p className="text-sm font-semibold text-gray-900">{label}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{desc}</p>
                    </div>
                    <div className="relative shrink-0 ml-4">
                      <input
                        type="checkbox"
                        className="sr-only peer"
                        checked={Boolean((obligaciones as any)[key])}
                        onChange={e => setObligaciones(p => ({ ...p, [key]: e.target.checked }))}
                      />
                      <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-blue-500 rounded-full peer peer-checked:bg-blue-600 transition-all" />
                      <div className="absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-all peer-checked:translate-x-5 shadow-sm" />
                    </div>
                  </label>
                ))}
              </div>

              <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                Estos datos afectan el XML generado para el SRI. Verifica con tu contador antes de cambiar.
              </div>
            </div>
          )}

          {tab === 'facturacion_fisica' && (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-start gap-3 mb-5">
                <div className="h-10 w-10 rounded-xl bg-emerald-50 flex items-center justify-center shrink-0">
                  <ShoppingCart className="h-5 w-5 text-emerald-600" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900">Facturación física / POS</h2>
                  <p className="text-sm text-gray-500">
                    Parámetros fiscales y operativos del punto de venta de productos.
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2">
                  <span className="text-sm font-semibold text-gray-900">Prefijo de comprobante</span>
                  <input
                    value={facturacionFisica.prefijo}
                    onChange={e => setFacturacionFisica(p => ({ ...p, prefijo: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    placeholder="POS-001-001"
                  />
                  <span className="block text-xs text-gray-500">Ejemplo: POS-001-001-000000001.</span>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-semibold text-gray-900">Secuencial actual</span>
                  <input
                    type="number"
                    min="0"
                    value={facturacionFisica.secuencial_actual}
                    onChange={e => setFacturacionFisica(p => ({ ...p, secuencial_actual: Number(e.target.value) || 0 }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                  <span className="block text-xs text-gray-500">La siguiente venta usará este número + 1.</span>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-semibold text-gray-900">IVA por defecto</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={facturacionFisica.iva_porcentaje}
                      onChange={e => setFacturacionFisica(p => ({ ...p, iva_porcentaje: Number(e.target.value) || 0 }))}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                    <span className="text-sm font-semibold text-gray-600">%</span>
                  </div>
                  <span className="block text-xs text-gray-500">Se usa cuando el producto no tiene tarifa propia.</span>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-semibold text-gray-900">Nombre consumidor final</span>
                  <input
                    value={facturacionFisica.consumidor_final_nombre}
                    onChange={e => setFacturacionFisica(p => ({ ...p, consumidor_final_nombre: e.target.value }))}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    placeholder="Consumidor Final"
                  />
                </label>
              </div>

              <label className="mt-4 flex items-center justify-between p-4 rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-gray-900">Descontar inventario automáticamente</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Al cobrar una venta POS se reduce la cantidad disponible del producto vendido.
                  </p>
                </div>
                <div className="relative shrink-0 ml-4">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={facturacionFisica.descontar_inventario}
                    onChange={e => setFacturacionFisica(p => ({ ...p, descontar_inventario: e.target.checked }))}
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-blue-500 rounded-full peer peer-checked:bg-blue-600 transition-all" />
                  <div className="absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-all peer-checked:translate-x-5 shadow-sm" />
                </div>
              </label>
            </div>
          )}

          {tab === 'sri' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-gray-200 bg-white p-5">
                <div className="flex items-start gap-3 mb-5">
                  <div className="h-10 w-10 rounded-xl bg-emerald-50 flex items-center justify-center shrink-0">
                    <FileCheck className="h-5 w-5 text-emerald-600" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Calendario base SRI</h2>
                    <p className="text-sm text-gray-500">
                      Resumen operativo de las obligaciones tributarias que más impactan la contabilidad.
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {[
                    { form: '104', title: 'Declaración IVA', freq: 'Mensual', note: 'Compensa IVA compras vs IVA ventas.' },
                    { form: '103', title: 'Retenciones', freq: 'Mensual', note: 'IR e IVA retenidos a terceros.' },
                    { form: '101 / 102', title: 'Impuesto a la renta', freq: 'Anual', note: 'Sociedades y personas naturales.' },
                    { form: 'ATS', title: 'Anexo transaccional', freq: 'Mensual', note: 'Ventas, compras y comprobantes.' },
                    { form: 'RDEP', title: 'Relación dependencia', freq: 'Anual', note: 'Información laboral y retenciones.' },
                    { form: 'Anticipo IR', title: 'Cuotas de anticipo', freq: 'Julio / Septiembre', note: 'Si aplica para el contribuyente.' },
                  ].map((item) => (
                    <div key={item.form} className="rounded-xl border border-gray-200 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                          Formulario {item.form}
                        </span>
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                          {item.freq}
                        </span>
                      </div>
                      <p className="mt-2 text-sm font-semibold text-gray-900">{item.title}</p>
                      <p className="mt-1 text-xs text-gray-500">{item.note}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 bg-white p-5">
                <h2 className="text-base font-bold text-gray-900 mb-4">Mapa de cuentas tributarias</h2>
                <div className="grid gap-4 md:grid-cols-2">
                  {[
                    {
                      title: 'Naturaleza deudora',
                      items: [
                        'IVA en compras / crédito tributario',
                        'Retención IR por cobrar',
                        'Retención IVA por cobrar',
                        'Anticipo IR pagado',
                        'Gasto ISD',
                      ],
                    },
                    {
                      title: 'Naturaleza acreedora',
                      items: [
                        'IVA en ventas / IVA cobrado',
                        'IVA por pagar al SRI',
                        'Retención IR por pagar',
                        'Retención IVA por pagar',
                        'Impuesto a la renta por pagar',
                      ],
                    },
                  ].map((group) => (
                    <div key={group.title} className="rounded-xl border border-gray-200 p-4">
                      <p className="text-sm font-semibold text-gray-900">{group.title}</p>
                      <ul className="mt-3 space-y-1.5 text-sm text-gray-600">
                        {group.items.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 bg-white p-5">
                <h2 className="text-base font-bold text-gray-900 mb-4">Asientos sugeridos</h2>
                <div className="grid gap-4 md:grid-cols-2">
                  {[
                    {
                      title: 'Compra gravada con IVA',
                      lines: [
                        'Debe: Inventario',
                        'Debe: IVA en compras / crédito tributario',
                        'Haber: Cuentas por pagar o bancos',
                      ],
                    },
                    {
                      title: 'Venta gravada con IVA',
                      lines: [
                        'Debe: Caja o cuentas por cobrar',
                        'Haber: Ventas',
                        'Haber: IVA en ventas',
                      ],
                    },
                    {
                      title: 'Retención IR',
                      lines: [
                        'Debe: Gasto o inventario base',
                        'Haber: Retención IR por pagar',
                        'Haber: Bancos por el neto',
                      ],
                    },
                    {
                      title: 'Liquidación IVA 104',
                      lines: [
                        'Debe: IVA en ventas',
                        'Haber: IVA en compras',
                        'Haber: IVA por pagar al SRI',
                      ],
                    },
                  ].map((entry) => (
                    <div key={entry.title} className="rounded-xl border border-dashed border-gray-300 p-4">
                      <p className="text-sm font-semibold text-gray-900">{entry.title}</p>
                      <ul className="mt-2 space-y-1 text-sm text-gray-600">
                        {entry.lines.map((line) => (
                          <li key={line}>• {line}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Footer guardar */}
          <div className="flex justify-end gap-3 pb-6">
            <Button variant="outline"
              onClick={() => {
                if (tab === 'firma') setFirma(DEFAULT_FIRMA)
                else if (tab === 'impuestos') setImpuestos(DEFAULT_IMPUESTOS)
                else if (tab === 'obligaciones') setObligaciones(DEFAULT_OBLIGACIONES)
                else if (tab === 'facturacion_fisica') setFacturacionFisica(DEFAULT_FACTURACION_FISICA)
              }}>
              Restablecer
            </Button>
            <Button onClick={guardar} disabled={guardando}
              className="bg-blue-600 hover:bg-blue-700 text-white px-8">
              {guardando
                ? <><RefreshCw className="h-4 w-4 mr-2 animate-spin" />Guardando...</>
                : <><Save className="h-4 w-4 mr-2" />Guardar cambios</>}
            </Button>
          </div>

        </div>
      )}
    </div>
  )
}
