'use client'

import { documentNumberOf, posSerie } from '@/lib/pos-emision'
import Image from 'next/image'
import type { ChangeEvent, Dispatch, RefObject, SetStateAction } from 'react'
import { AlertCircle, Building2, CheckCircle2, FileCheck, Receipt, RefreshCw, Scale, ShoppingCart, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { estadoCertificado, OBLIGATION_FIELDS, SRI_FORMS, SUGGESTED_TAX_ENTRIES, TAX_ACCOUNT_GROUPS, TAX_FIELDS, type FacturacionFisicaConfig, type Impuestos, type Obligaciones, type PerfilFirma } from '../_lib/fiscal-config'

type FiscalSignatureSectionProps = {
  firma: PerfilFirma
  setFirma: Dispatch<SetStateAction<PerfilFirma>>
  logoPreviewUrl: string | null
  logoRef: RefObject<HTMLInputElement | null>
  p12Ref: RefObject<HTMLInputElement | null>
  uploadingLogo: boolean
  uploadingP12: boolean
  subirLogo: (event: ChangeEvent<HTMLInputElement>) => void
  subirP12: (event: ChangeEvent<HTMLInputElement>) => void
  vigenciaOk: boolean
}

export function FiscalSignatureSection({ firma, setFirma, logoPreviewUrl, logoRef, p12Ref, uploadingLogo, uploadingP12, subirLogo, subirP12, vigenciaOk }: FiscalSignatureSectionProps) {
  return (
    <>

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
                      {amb === 'pruebas' ? 'Pruebas' : 'Producción'}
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
                <div className="grid grid-cols-2 gap-3">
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
                      {t === 'archivo' ? 'Archivo (.p12)' : 'Token'}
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
                      placeholder={firma.certificado_password_configurada
                        ? '•••••••• guardada (escribe solo si quieres cambiarla)'
                        : 'Contraseña del archivo .p12'}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      Se usa para firmar · se guarda cifrada y nunca se vuelve a mostrar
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
                        {(() => {
                          const estado = estadoCertificado(firma)
                          if (estado.estado === 'sin-certificado') return null
                          const estilos = {
                            'verificado': 'bg-green-100 text-green-800 border-green-300',
                            'por-vencer': 'bg-amber-100 text-amber-800 border-amber-300',
                            'vencido': 'bg-red-100 text-red-800 border-red-300',
                            'sin-verificar': 'bg-gray-100 text-gray-700 border-gray-300',
                          }[estado.estado]
                          return (
                            <p
                              role="status"
                              data-estado-certificado={estado.estado}
                              className={`inline-block text-xs font-semibold px-3 py-1 rounded-full border mt-1 mb-3 ${estilos}`}
                            >
                              {estado.texto}
                            </p>
                          )
                        })()}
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

    </>
  )
}

type FiscalTaxesSectionProps = {
  impuestos: Impuestos
  setImpuestos: Dispatch<SetStateAction<Impuestos>>
}

export function FiscalTaxesSection({ impuestos, setImpuestos }: FiscalTaxesSectionProps) {
  return (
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
                {TAX_FIELDS.map(({ key, label, hint, step }) => (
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
                          value={Number(impuestos[key] ?? 0)}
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

  )
}

type FiscalObligationsSectionProps = {
  obligaciones: Obligaciones
  setObligaciones: Dispatch<SetStateAction<Obligaciones>>
}

export function FiscalObligationsSection({ obligaciones, setObligaciones }: FiscalObligationsSectionProps) {
  return (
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
                {OBLIGATION_FIELDS.map(({ key, label, desc }) => (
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
                        checked={Boolean(obligaciones[key])}
                        onChange={e => setObligaciones(p => ({ ...p, [key]: e.target.checked }))}
                      />
                      <div className="w-11 h-6 bg-gray-200 peer-focus:ring-2 peer-focus:ring-blue-500 rounded-full peer peer-checked:bg-blue-600 transition-all" />
                      <div className="absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-all peer-checked:translate-x-5 shadow-sm" />
                    </div>
                  </label>
                ))}
              </div>

              {obligaciones.contribuyente_especial && (
                <div className="mt-3">
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    N.º de resolución de contribuyente especial <span className="text-red-500">*</span>
                  </label>
                  <input
                    value={obligaciones.contribuyente_especial_resolucion || ''}
                    onChange={e => setObligaciones(p => ({
                      ...p,
                      contribuyente_especial_resolucion: e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 13),
                    }))}
                    placeholder="Ej.: 12345"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                  <p className="text-xs text-gray-400 mt-1">
                    Va en cada factura electrónica. Sin este número no se puede emitir (3 a 13 letras o números).
                  </p>
                </div>
              )}

              {obligaciones.agente_retencion && (
                <div className="mt-4">
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">
                    N.º de resolución de agente de retención
                  </label>
                  <input
                    value={obligaciones.agente_retencion_resolucion || ''}
                    onChange={e => setObligaciones(p => ({
                      ...p,
                      agente_retencion_resolucion: e.target.value.replace(/\D/g, '').slice(0, 8),
                    }))}
                    placeholder="Ej.: 1"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                  <p className="text-xs text-gray-400 mt-1">
                    Solo el número (hasta 8 dígitos). Sale en tus comprobantes como «Agente de Retención Resolución No.». Déjalo vacío si el SRI no te designó por resolución.
                  </p>
                </div>
              )}

              <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                Estos datos afectan el XML generado para el SRI. Verifica con tu contador antes de cambiar.
              </div>
            </div>
  )
}

type FiscalPosSectionProps = {
  firma: PerfilFirma
  negocioPopular: boolean
  facturacionFisica: FacturacionFisicaConfig
  setFacturacionFisica: Dispatch<SetStateAction<FacturacionFisicaConfig>>
}

export function FiscalPosSection({ firma, negocioPopular, facturacionFisica, setFacturacionFisica }: FiscalPosSectionProps) {
  const escrito = String(facturacionFisica.punto_emision ?? '')
  const serie = posSerie(firma, facturacionFisica)
  const ultimo = facturacionFisica.ultimo_electronico ?? serie.ultimo
  const campo = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:bg-gray-100'
  return (
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-start gap-3 mb-5">
                <div className="h-10 w-10 rounded-xl bg-emerald-50 flex items-center justify-center shrink-0">
                  <ShoppingCart className="h-5 w-5 text-emerald-600" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-gray-900">Punto de venta</h2>
                  <p className="text-sm text-gray-500">
                    {negocioPopular ? 'Tu empresa es negocio popular: el Punto de venta emite notas de venta.' : 'El Punto de venta emite facturas electrónicas autorizadas por el SRI.'}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {negocioPopular ? (<>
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
                </>) : (<>
                <label className="space-y-2">
                  <span className="text-sm font-semibold text-gray-900">Punto de emisión</span>
                  <input
                    value={escrito}
                    inputMode="numeric"
                    maxLength={3}
                    onChange={e => setFacturacionFisica(p => ({ ...p, punto_emision: e.target.value.replace(/\D/g, ''), ultimo_electronico: undefined }))}
                    className={campo}
                    placeholder={`${firma.punto_emision || '001'} (el mismo de Facturas)`}
                  />
                  <span className="block text-xs text-gray-500">Déjalo vacío para compartir la numeración de Facturas. Con uno propio, por ejemplo 002, debe estar autorizado para ti en el SRI.</span>
                </label>

                <label className="space-y-2">
                  <span className="text-sm font-semibold text-gray-900">Último número emitido</span>
                  <input
                    type="number"
                    min={serie.ultimo}
                    disabled={!serie.propia}
                    value={ultimo}
                    onChange={e => setFacturacionFisica(p => ({ ...p, ultimo_electronico: Number(e.target.value) || 0 }))}
                    className={campo}
                  />
                  <span className="block text-xs text-gray-500">La próxima venta será {documentNumberOf(serie, ultimo + 1)}. El número solo puede subir.</span>
                </label>
                </>)}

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

              {negocioPopular ? (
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
              ) : null}
            </div>
  )
}

export function FiscalSriGuideSection() {
  return (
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
                  {SRI_FORMS.map((item) => (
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
                  {TAX_ACCOUNT_GROUPS.map((group) => (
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
                  {SUGGESTED_TAX_ENTRIES.map((entry) => (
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
  )
}
