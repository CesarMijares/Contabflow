'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  COMPROBANTES, numeroComprobante, planearSecuenciales, validarUltimoEmitido,
  type SecuencialAmbiente, type Secuenciales,
} from '@/lib/secuenciales'

type Datos = {
  ambiente: SecuencialAmbiente
  establecimiento: string
  puntoEmision: string
  puedeEditar: boolean
  secuenciales: Record<SecuencialAmbiente, Secuenciales>
  historial: { at: string; por: string; ambiente: string; comprobante: string; de: number; a: number }[]
}

const NOMBRE_AMBIENTE = { pruebas: 'Pruebas', produccion: 'Producción' } as const

/** Último número emitido de cada comprobante, por ambiente (H-07). */
export function NumeracionComprobantes({ companyId, getToken }: { companyId: string; getToken: () => Promise<string> }) {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [ambiente, setAmbiente] = useState<SecuencialAmbiente>('pruebas')
  const [valores, setValores] = useState<Record<string, string>>({})
  const [confirmar, setConfirmar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)

  const cargar = useCallback(async (primera = false) => {
    try {
      const res = await fetch(`/api/configuracion-fiscal/secuenciales?companyId=${encodeURIComponent(companyId)}`, {
        headers: { Authorization: `Bearer ${await getToken()}` },
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error || 'No se pudo cargar la numeración.')
      setDatos(json as Datos)
      if (primera) setAmbiente(json.ambiente)
    } catch (error) {
      setAviso({ ok: false, texto: error instanceof Error ? error.message : 'No se pudo cargar la numeración.' })
    }
  }, [companyId, getToken])

  useEffect(() => { void cargar(true) }, [cargar])

  if (!datos) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-500">
        {aviso ? aviso.texto : 'Cargando la numeración de comprobantes…'}
      </div>
    )
  }

  const usados = datos.secuenciales[ambiente]
  const { cambios, errores } = planearSecuenciales(usados, valores)

  const guardar = async () => {
    setGuardando(true)
    setAviso(null)
    try {
      const res = await fetch('/api/configuracion-fiscal/secuenciales', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, ambiente, ultimos: Object.fromEntries(cambios.map(c => [c.key, c.a])) }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) throw new Error(json?.error || 'No se pudo guardar la numeración.')
      setValores({})
      setAviso({ ok: true, texto: 'Numeración guardada.' })
    } catch (error) {
      setAviso({ ok: false, texto: error instanceof Error ? error.message : 'No se pudo guardar la numeración.' })
    } finally {
      setGuardando(false)
      setConfirmar(false)
      await cargar()
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5" data-testid="numeracion-comprobantes">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400">Numeración de comprobantes</h2>
          <p className="mt-1 text-sm text-gray-600">
            ¿Vienes de otro sistema? Escribe el último número que emitiste y ContabFlow sigue con el siguiente. Si nunca emitiste, déjalo así.
          </p>
        </div>
        <label className="text-sm text-gray-600">
          Ambiente{' '}
          <select
            value={ambiente}
            onChange={e => { setAmbiente(e.target.value as SecuencialAmbiente); setValores({}); setAviso(null) }}
            className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm"
          >
            <option value="pruebas">Pruebas</option>
            <option value="produccion">Producción</option>
          </select>
        </label>
      </div>

      <div className="divide-y divide-gray-100">
        <div className="hidden grid-cols-[1.3fr_1fr_1.2fr] gap-3 pb-2 text-xs font-semibold text-gray-500 sm:grid">
          <span>Comprobante</span><span>Último número emitido</span><span>El próximo será</span>
        </div>
        {COMPROBANTES.map(({ key, label }) => {
          const revision = validarUltimoEmitido(valores[key], usados[key])
          return (
            <div key={key} className="grid grid-cols-2 items-center gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[1.3fr_1fr_1.2fr]">
              <label htmlFor={`sec-${key}`} className="col-span-2 text-sm font-medium text-gray-800 sm:col-span-1">
                {label}
                <span className="block text-xs font-normal text-gray-500">
                  {usados[key] ? `En ContabFlow: ${usados[key]}` : 'Aún sin numeración'}
                </span>
              </label>
              <input
                id={`sec-${key}`}
                inputMode="numeric"
                disabled={!datos.puedeEditar || guardando}
                value={valores[key] ?? (usados[key] ? String(usados[key]) : '')}
                onChange={e => { setValores(v => ({ ...v, [key]: e.target.value })); setAviso(null) }}
                placeholder="0"
                aria-invalid={Boolean(revision.error)}
                aria-describedby={`sec-${key}-info`}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 aria-[invalid=true]:border-red-500"
              />
              <span id={`sec-${key}-info`} className={revision.error ? 'text-xs text-red-700' : 'font-mono text-sm text-gray-800'}>
                {revision.error || numeroComprobante(datos.establecimiento, datos.puntoEmision, revision.numero + 1)}
              </span>
            </div>
          )
        })}
      </div>

      {!datos.puedeEditar && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
          Solo el dueño o un administrador puede cambiar la numeración.
        </p>
      )}
      {aviso && (
        <p role="status" className={`mt-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${aviso.ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
          {aviso.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          {aviso.texto}
        </p>
      )}

      {datos.puedeEditar && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-gray-500">Cada ambiente lleva su propia numeración.</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={guardando || !Object.keys(valores).length} onClick={() => setValores({})}>
              Descartar
            </Button>
            <Button size="sm" disabled={guardando || errores.length > 0 || !cambios.length} onClick={() => setConfirmar(true)}>
              {guardando && <RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin" />}
              Guardar numeración
            </Button>
          </div>
        </div>
      )}

      {datos.historial.length > 0 && (
        <details className="mt-4 text-xs text-gray-600">
          <summary className="cursor-pointer font-medium">Historial de cambios</summary>
          <ul className="mt-2 space-y-1">
            {datos.historial.map((h, i) => (
              <li key={`${h.at}-${i}`}>
                {new Date(h.at).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' })} · {h.comprobante}: {h.de} → {h.a} ({h.ambiente === 'produccion' ? 'producción' : 'pruebas'}) · {h.por}
              </li>
            ))}
          </ul>
        </details>
      )}

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revisa antes de guardar</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Ambiente: <strong>{NOMBRE_AMBIENTE[ambiente]}</strong></p>
                {cambios.map(c => (
                  <p key={c.key}>
                    {c.label}: último emitido <strong>{c.a}</strong>, el próximo será{' '}
                    <strong className="font-mono">{numeroComprobante(datos.establecimiento, datos.puntoEmision, c.a + 1)}</strong>
                  </p>
                ))}
                <p>Después de guardar puedes subir estos números, pero <strong>no bajarlos</strong>.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={guardando}>Volver</AlertDialogCancel>
            <AlertDialogAction disabled={guardando} onClick={e => { e.preventDefault(); void guardar() }}>Sí, guardar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
