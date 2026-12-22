'use client'
// src/app/(authed)/configuracion-fiscal/page.tsx

import { useCallback, useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useAuth } from '@/contexts/auth-context'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  FileCheck, AlertCircle, CheckCircle2,
  Shield, Save, RefreshCw, Receipt, Scale,
  ShoppingCart,
} from 'lucide-react'


import {
  DEFAULT_FACTURACION_FISICA,
  DEFAULT_FIRMA,
  DEFAULT_IMPUESTOS,
  DEFAULT_OBLIGACIONES,
  type FacturacionFisicaConfig,
  type Impuestos,
  type Obligaciones,
  type PerfilFirma,
} from './_lib/fiscal-config'
import {
  FiscalObligationsSection,
  FiscalPosSection,
  FiscalSignatureSection,
  FiscalSriGuideSection,
  FiscalTaxesSection,
} from './_components/fiscal-sections'
import { NumeracionComprobantes } from './_components/numeracion-comprobantes'

export default function ConfiguracionFiscalPage() {
  const { userProfile, user }  = useAuth()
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
  // Valores guardados: para detectar un cambio de ambiente SRI y no reenviar un secuencial viejo.
  const [firmaGuardada, setFirmaGuardada] = useState<{ ambiente: string; secuencial: number }>({ ambiente: 'pruebas', secuencial: 0 })
  const [confirmarAmbiente, setConfirmarAmbiente] = useState(false)
  const [rucConfirmacion, setRucConfirmacion] = useState('')
  const p12Ref  = useRef<HTMLInputElement>(null)
  const logoRef = useRef<HTMLInputElement>(null)

  
  useEffect(() => {
    if (!companyId || !user) {
      setLoading(false)
      return
    }

    const cargar = async () => {
      try {
        setLoading(true)
        const token = await user.getIdToken()
        const response = await fetch(`/api/configuracion-fiscal/load?companyId=${encodeURIComponent(companyId)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        })
        const result = await response.json().catch(() => null)
        if (!response.ok) {
          flash(result?.error || 'No se pudo cargar la configuracion fiscal', false)
          return
        }

        const companyData = result?.company ?? {}
        setFirmaGuardada({
          ambiente: result?.firma?.ambiente === 'produccion' ? 'produccion' : 'pruebas',
          secuencial: Number(result?.firma?.secuencial_actual ?? 0) || 0,
        })
        setFirma({
          ...DEFAULT_FIRMA,
          nombre_comercial: companyData.name || '',
          razon_social: companyData.legalName || companyData.name || '',
          ...(result?.firma ?? {}),
          ruc: result?.firma?.ruc || companyData.ruc || '',
        })

        if (result?.impuestos) setImpuestos({ ...DEFAULT_IMPUESTOS, ...result.impuestos as Impuestos })
        if (result?.obligaciones) setObligaciones({ ...DEFAULT_OBLIGACIONES, ...result.obligaciones as Obligaciones })
        if (result?.facturacionFisica) {
          setFacturacionFisica({
            ...DEFAULT_FACTURACION_FISICA,
            ...result.facturacionFisica as FacturacionFisicaConfig,
          })
        }
      } catch (error) {
        flash(error instanceof Error ? error.message : 'No se pudo cargar la configuracion fiscal', false)
      } finally { setLoading(false) }
    }
    void cargar()
  }, [companyId, user])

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
          // Sirve tanto el logo guardado en Firestore como los antiguos de Blob.
          `/api/configuracion-fiscal/logo?companyId=${encodeURIComponent(companyId)}`,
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
    // Los errores quedan hasta que el usuario los cierra; los avisos de éxito, 8 s.
    if (ok) setTimeout(() => setMsg(current => (current?.t === t ? null : current)), 8000)
  }

  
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

      // El .p12 se guarda cifrado en Firestore desde el servidor (ya no en Vercel Blob).
      const uploadResponse = await fetch('/api/configuracion-fiscal/certificado', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      const uploadResult = await uploadResponse.json().catch(() => null)
      if (!uploadResponse.ok) {
        throw new Error(uploadResult?.error || 'No se pudo cargar el certificado')
      }

      setFirma(p => ({
        ...p,
        certificado_url: '',
        certificado_pathname: String(uploadResult?.pathname || ''),
        certificado_nombre: String(uploadResult?.nombre || file.name),
        certificado_verificado_at: undefined,
        certificado_verificado_para: undefined,
        fecha_vigencia: undefined,
        propietario: undefined,
      }))
      flash('Certificado cargado. Escribe la contraseña y pulsa Guardar para verificarlo.')
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Error al subir el certificado', false)
    }
    finally { setUploadingP12(false) }
  }

  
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

      const uploadResponse = await fetch('/api/configuracion-fiscal/logo', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      })

      if (!uploadResponse.ok) {
        const result = await uploadResponse.json().catch(() => null)
        throw new Error(result?.error || 'No se pudo cargar el logo')
      }

      const localPreview = URL.createObjectURL(file)

      setLogoPreviewUrl(current => {
        if (current?.startsWith('blob:')) {
          URL.revokeObjectURL(current)
        }
        return localPreview
      })
      // El servidor ya lo dejó guardado; el formulario queda con la misma referencia.
      setFirma(p => ({ ...p, logo_url: '', logo_pathname: 'firestore:logo_emisor' }))
      flash('Logo guardado ✓ · saldrá en el RIDE de las facturas')
    } catch (error) { flash(error instanceof Error ? error.message : 'Error al subir el logo', false) }
    finally { setUploadingLogo(false) }
  }

  
  const getToken = useCallback(async () => (user ? user.getIdToken() : ''), [user])

  async function guardar(confirmacionAmbiente?: string) {
    if (!companyId || !user) return
    const cambiaAmbiente = tab === 'firma' && firma.ambiente !== firmaGuardada.ambiente
    if (cambiaAmbiente && !confirmacionAmbiente) {
      setRucConfirmacion('')
      setConfirmarAmbiente(true)
      return
    }
    setGuardando(true)
    try {
      // El secuencial solo se envía si el usuario lo cambió (otra pestaña pudo emitir mientras tanto).
      const { secuencial_actual, ...firmaSinSecuencial } = firma
      const firmaPayload = {
        ...(secuencial_actual !== firmaGuardada.secuencial ? firma : firmaSinSecuencial),
        ...(cambiaAmbiente ? { confirmacion_ambiente: confirmacionAmbiente } : {}),
      }
      const payloadByTab = {
        firma: firmaPayload,
        impuestos,
        obligaciones,
        facturacion_fisica: facturacionFisica,
      } as const
      const token = await user.getIdToken()
      const response = await fetch('/api/configuracion-fiscal/save', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId,
          section: tab === 'sri' ? 'obligaciones' : tab,
          payload: payloadByTab[(tab === 'sri' ? 'obligaciones' : tab) as keyof typeof payloadByTab],
        }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || 'Error al guardar')
      if (tab === 'firma') {
        setFirmaGuardada({
          ambiente: firma.ambiente,
          secuencial: Number(result?.secuencial_actual ?? firma.secuencial_actual ?? 0) || 0,
        })
        if (typeof result?.secuencial_actual === 'number') {
          setFirma(p => ({ ...p, secuencial_actual: result.secuencial_actual }))
        }
        // La contraseña ya quedó cifrada en el servidor: se borra del formulario.
        setFirma(p => ({
          ...p,
          ...(result?.certificado ?? {}),
          certificado_password: '',
          certificado_password_configurada: p.certificado_password_configurada || Boolean(p.certificado_password),
        }))
      }
      flash(result?.certificado
        ? `Cambios guardados · certificado válido hasta ${result.certificado.fecha_vigencia}`
        : 'Cambios guardados')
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
    { k: 'facturacion_fisica', l: 'Punto de venta', icon: ShoppingCart },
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
        <Link
          href="/configuracion-fiscal/asistente"
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-100"
        >
          Revisar mi configuración tributaria (asistente)
        </Link>
      </div>

      {/* Toast */}
      {/* Aviso fijo abajo a la derecha: se ve aunque el botón Guardar esté al final de la página */}
      {msg && (
        <div
          role={msg.ok ? 'status' : 'alert'}
          aria-live={msg.ok ? 'polite' : 'assertive'}
          className={`fixed bottom-6 right-6 z-50 flex max-w-md items-start gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            msg.ok
              ? 'border-green-200 bg-green-50 text-green-700'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {msg.ok
            ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            : <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />}
          <span className="flex-1">{msg.t}</span>
          <button
            type="button"
            onClick={() => setMsg(null)}
            aria-label="Cerrar aviso"
            className="ml-2 rounded px-1 leading-none opacity-70 hover:opacity-100"
          >
            ×
          </button>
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

          
          {tab === 'firma' && (
            <FiscalSignatureSection
              firma={firma}
              setFirma={setFirma}
              logoPreviewUrl={logoPreviewUrl}
              logoRef={logoRef}
              p12Ref={p12Ref}
              uploadingLogo={uploadingLogo}
              uploadingP12={uploadingP12}
              subirLogo={subirLogo}
              subirP12={subirP12}
              vigenciaOk={vigenciaOk}
            />
          )}

          {tab === 'firma' && companyId && user && <NumeracionComprobantes companyId={companyId} getToken={getToken} />}

          {tab === 'impuestos' && <FiscalTaxesSection impuestos={impuestos} setImpuestos={setImpuestos} />}

          {tab === 'obligaciones' && <FiscalObligationsSection obligaciones={obligaciones} setObligaciones={setObligaciones} />}

          {tab === 'facturacion_fisica' && <FiscalPosSection firma={firma} negocioPopular={obligaciones.negocio_popular} facturacionFisica={facturacionFisica} setFacturacionFisica={setFacturacionFisica} />}

          {tab === 'sri' && <FiscalSriGuideSection />}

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
            <Button onClick={() => guardar()} disabled={guardando}
              className="bg-blue-600 hover:bg-blue-700 text-white px-8">
              {guardando
                ? <><RefreshCw className="h-4 w-4 mr-2 animate-spin" />Guardando...</>
                : <><Save className="h-4 w-4 mr-2" />Guardar cambios</>}
            </Button>
          </div>

        </div>
      )}

      <AlertDialog open={confirmarAmbiente} onOpenChange={setConfirmarAmbiente}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {firma.ambiente === 'produccion' ? 'Pasar a producción del SRI' : 'Volver al ambiente de pruebas'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {firma.ambiente === 'produccion' ? (
                  <>
                    <p>Desde ahora las facturas que emitas tendrán <strong>validez fiscal</strong> ante el SRI.</p>
                    <p>Requisitos: firma verificada y vigente, datos del emisor completos y al menos una factura autorizada en pruebas.</p>
                  </>
                ) : (
                  <p>Las facturas nuevas irán al ambiente de pruebas y <strong>no tendrán validez fiscal</strong>.</p>
                )}
                <p>Solo el dueño o un administrador puede hacer este cambio. Para confirmar, escribe el RUC del emisor.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <input
            value={rucConfirmacion}
            onChange={e => setRucConfirmacion(e.target.value.replace(/\D/g, '').slice(0, 13))}
            inputMode="numeric"
            placeholder="RUC de 13 dígitos"
            aria-label="RUC del emisor para confirmar"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={rucConfirmacion !== String(firma.ruc || '')}
              onClick={() => { setConfirmarAmbiente(false); void guardar(rucConfirmacion) }}
            >
              Confirmar cambio
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

