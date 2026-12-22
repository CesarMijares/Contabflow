'use client';

/**
 * Asistente tributario (prototipo p66 aprobado): 5 pasos que sugieren régimen, contabilidad y
 * calificaciones a partir del RUC, la forma jurídica, los ingresos y la actividad. La lógica está en
 * src/lib/perfil-tributario.ts y el servidor la recalcula al guardar.
 */
import { resolucionAgente } from '@/lib/resoluciones-sri';
import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Info, Lightbulb, Loader2, XCircle } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ACTIVIDADES,
  ACTIVIDAD_PUBLICA,
  CALIFICACIONES,
  FORMAS,
  INGRESOS,
  categoriaRuc,
  leyendas, problemaResolucion,
  obligacionesPrincipales,
  sugerirContabilidad,
  sugerirRegimen,
  type CalificacionId,
  type RangoIngresos,
} from '@/lib/perfil-tributario';

const PASOS = ['RUC', 'Tipo', 'Ingresos', 'Calificaciones', 'Confirmar'];

function Aviso({ tono, children }: { tono: 'ok' | 'info' | 'warn' | 'error'; children: React.ReactNode }) {
  const estilos = {
    ok: 'border-green-200 bg-green-50 text-green-900',
    info: 'border-blue-200 bg-blue-50 text-blue-900',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    error: 'border-red-200 bg-red-50 text-red-900',
  }[tono];
  const Icono = { ok: CheckCircle2, info: Lightbulb, warn: AlertTriangle, error: XCircle }[tono];
  return (
    <div className={`mt-3 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${estilos}`}>
      <Icono className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export default function AsistenteTributarioPage() {
  return (
    <Suspense fallback={null}>
      <AsistenteTributario />
    </Suspense>
  );
}

function AsistenteTributario() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId;
  const router = useRouter();
  const desdeOnboarding = useSearchParams().get('origen') === 'crear-empresa';

  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [paso, setPaso] = useState(1);
  const [ruc, setRuc] = useState('');
  const [rucBloqueado, setRucBloqueado] = useState(false);
  const [razonSocial, setRazonSocial] = useState('');
  const [forma, setForma] = useState('');
  const [rango, setRango] = useState<RangoIngresos | ''>('');
  const [actividad, setActividad] = useState('');
  const [calif, setCalif] = useState<Partial<Record<CalificacionId, boolean>>>({});
  const [resoluciones, setResoluciones] = useState<Partial<Record<CalificacionId, string>>>({});
  const [confirmado, setConfirmado] = useState(false);

  useEffect(() => {
    if (!user || !companyId) return;
    (async () => {
      try {
        const res = await fetch(`/api/configuracion-fiscal/asistente?companyId=${encodeURIComponent(companyId)}`, {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo cargar.');
        setRuc(data.ruc || '');
        setRucBloqueado(Boolean(data.rucBloqueado));
        setRazonSocial(data.razonSocial || '');
        const p = data.perfil;
        if (p) {
          setForma(p.forma || '');
          setRango(p.rangoIngresos || '');
          setActividad(p.actividad || '');
          setCalif(p.calificaciones || {});
          setResoluciones(p.resoluciones || {});
        }
      } catch (e: any) {
        setError(e?.message || 'No se pudo cargar.');
      } finally {
        setCargando(false);
      }
    })();
  }, [user, companyId]);

  const cat = categoriaRuc(ruc);
  const categoria = cat.ok ? cat.categoria : null;
  const formas = categoria ? FORMAS[categoria] : [];
  const actividades = categoria === 'publica' ? [ACTIVIDAD_PUBLICA] : ACTIVIDADES;
  const actividadEfectiva = categoria === 'publica' ? ACTIVIDAD_PUBLICA.id : actividad;
  const regimen = useMemo(
    () => (categoria && rango && actividadEfectiva ? sugerirRegimen(categoria, rango, actividadEfectiva) : null),
    [categoria, rango, actividadEfectiva]
  );
  const contabilidad = categoria && rango ? sugerirContabilidad(categoria, rango) : null;
  const formaElegida = formas.find((f) => f.id === forma);

  const pasoValido =
    paso === 1 ? cat.ok && razonSocial.trim().length > 2
    : paso === 2 ? Boolean(formaElegida)
    : paso === 3 ? Boolean(regimen)
    : paso === 4 ? CALIFICACIONES.every((c) => !calif[c.id] || !problemaResolucion(c.id, resoluciones[c.id]))
    : confirmado;

  async function guardar() {
    if (!user || !companyId) return;
    setGuardando(true);
    setError('');
    try {
      const res = await fetch('/api/configuracion-fiscal/asistente', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({
          companyId,
          confirmado,
          respuestas: { ruc, razonSocial, forma, rangoIngresos: rango, actividad: actividadEfectiva, calificaciones: calif, resoluciones },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.');
      router.push(desdeOnboarding ? '/dashboard' : '/configuracion-fiscal');
      router.refresh();
    } catch (e: any) {
      setError(e?.message || 'No se pudo guardar.');
    } finally {
      setGuardando(false);
    }
  }

  if (cargando) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-6 h-72 w-full" />
      </div>
    );
  }

  const chip = (activo: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm transition ${activo ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}`;

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <div className="rounded-2xl border bg-white p-5 sm:p-6">
        <h1 className="text-2xl font-bold text-gray-900">Configura tu empresa</h1>
        <p className="mt-1 text-sm text-gray-500">
          5 preguntas para dejar lista tu configuración tributaria. Te <b>sugerimos</b> régimen y obligaciones; al final confirmas con lo que dice tu RUC.
        </p>

        <ol className="mt-5 mb-6 flex gap-1.5" aria-label="Pasos">
          {PASOS.map((nombre, i) => {
            const n = i + 1;
            const estado = n < paso ? 'text-green-600' : n === paso ? 'text-blue-600' : 'text-slate-400';
            const barra = n < paso ? 'bg-green-600' : n === paso ? 'bg-blue-600' : 'bg-slate-200';
            return (
              <li key={nombre} className={`flex-1 text-center text-xs font-semibold ${estado}`} aria-current={n === paso ? 'step' : undefined}>
                <span className={`mb-1.5 block h-1 rounded ${barra}`} />
                <span className="hidden sm:inline">{n}. {nombre}</span>
              </li>
            );
          })}
        </ol>

        {paso === 1 && (
          <section>
            <h2 className="text-lg font-semibold">1 · Tu RUC</h2>
            <p className="text-sm text-gray-500">Con el tercer dígito sabemos si eres persona natural, sociedad privada o entidad pública.</p>
            <label className="mt-4 mb-1 block text-sm font-medium text-slate-600" htmlFor="ruc">RUC</label>
            <Input id="ruc" inputMode="numeric" maxLength={13} value={ruc} disabled={rucBloqueado} placeholder="13 dígitos, termina en 001" onChange={(e) => { setRuc(e.target.value.replace(/\D/g, '')); setForma(''); }} />
            {rucBloqueado && <p className="mt-1 text-xs text-gray-500">Es el RUC de Configuración fiscal. Si es otro, cámbialo allí.</p>}
            <label className="mt-3 mb-1 block text-sm font-medium text-slate-600" htmlFor="rs">Razón social (como está en el RUC)</label>
            <Input id="rs" value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} />
            {ruc.length > 0 &&
              (cat.ok ? (
                <Aviso tono="ok"><b>{cat.texto}</b><div className="mt-0.5 text-xs opacity-80">{cat.motivo}</div></Aviso>
              ) : (
                <Aviso tono="error">RUC no válido. {cat.motivo}</Aviso>
              ))}
          </section>
        )}

        {paso === 2 && categoria && (
          <section>
            <h2 className="text-lg font-semibold">2 · ¿Qué tipo de contribuyente eres?</h2>
            <p className="text-sm text-gray-500">Según tu RUC: {cat.ok ? cat.texto.toLowerCase() : ''}. Elige tu forma jurídica.</p>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {formas.map((f) => (
                <button key={f.id} type="button" onClick={() => setForma(f.id)} aria-pressed={forma === f.id} className={`rounded-xl border-2 p-3 text-left ${forma === f.id ? 'border-blue-600 bg-blue-50' : 'border-slate-200 hover:border-slate-300'}`}>
                  <b className="block text-sm">{f.t}</b>
                  {f.d && <span className="text-xs text-gray-500">{f.d}</span>}
                </button>
              ))}
            </div>
            {forma === 'sinlucro' && <Aviso tono="info">Obligadas a llevar contabilidad, con <b>régimen especial de exención de Impuesto a la Renta</b> si cumplen sus fines.</Aviso>}
          </section>
        )}

        {paso === 3 && (
          <section>
            <h2 className="text-lg font-semibold">3 · Ingresos y actividad</h2>
            <p className="text-sm text-gray-500">Con esto sugerimos el régimen. No guardamos montos exactos: solo el rango.</p>
            <p className="mt-4 mb-1.5 text-sm font-medium text-slate-600">Ingresos brutos del último año (o lo que esperas facturar)</p>
            <div className="flex flex-wrap gap-1.5">
              {INGRESOS.map((i) => <button key={i.id} type="button" className={chip(rango === i.id)} aria-pressed={rango === i.id} onClick={() => setRango(i.id)}>{i.t}</button>)}
            </div>
            <p className="mt-4 mb-1.5 text-sm font-medium text-slate-600">Actividad principal</p>
            <div className="flex flex-wrap gap-1.5">
              {actividades.map((a) => <button key={a.id} type="button" className={chip(actividadEfectiva === a.id)} aria-pressed={actividadEfectiva === a.id} onClick={() => setActividad(a.id)}>{a.t}</button>)}
            </div>
            {regimen && <Aviso tono="info">Régimen sugerido: <b>{regimen.texto}</b><div className="mt-0.5 text-xs opacity-80">{regimen.motivo}</div></Aviso>}
          </section>
        )}

        {paso === 4 && (
          <section>
            <h2 className="text-lg font-semibold">4 · Calificaciones del SRI</h2>
            <p className="text-sm text-gray-500">Marca solo las que constan en tu RUC. Si no estás seguro, déjalas sin marcar: se pueden cambiar en Configuración fiscal.</p>
            <div className="mt-3 space-y-2">
              {CALIFICACIONES.map((c) => (
                <div key={c.id} className="rounded-xl border p-3">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input type="checkbox" className="mt-1 h-4 w-4" checked={Boolean(calif[c.id])} onChange={(e) => setCalif({ ...calif, [c.id]: e.target.checked })} />
                    <span>
                      <b className="text-sm">{c.t}</b>
                      {'verificar' in c && c.verificar && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">verificar leyenda</span>}
                      <span className="block text-xs text-gray-500">{c.d}</span>
                    </span>
                  </label>
                  {calif[c.id] && (
                    <div className="mt-2 pl-6">
                      {c.resolucion && (
                        <>
                          <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor={`res-${c.id}`}>N.º de resolución</label>
                          <Input id={`res-${c.id}`} maxLength={60} aria-describedby={`res-ayuda-${c.id}`} placeholder={c.id === 'especial' ? 'Ej.: 12345' : 'Ej.: NAC-DNCRASC20-00000001'} value={resoluciones[c.id] || ''} onChange={(e) => setResoluciones({ ...resoluciones, [c.id]: e.target.value })} />
                          <p id={`res-ayuda-${c.id}`} className={`mt-1 text-xs ${resoluciones[c.id] && problemaResolucion(c.id, resoluciones[c.id]) ? 'text-red-700' : 'text-slate-600'}`}>
                            {resoluciones[c.id] && problemaResolucion(c.id, resoluciones[c.id])
                              ? problemaResolucion(c.id, resoluciones[c.id])
                              : c.id === 'especial'
                                ? 'Obligatorio: sin este número no se puede emitir (3 a 13 letras o números).'
                                : c.id === 'agente'
                                  ? resolucionAgente(resoluciones.agente)
                                    ? `En tus comprobantes saldrá «Agente de Retención Resolución No. ${resolucionAgente(resoluciones.agente)}».`
                                    : 'Déjalo vacío si el SRI no te designó por resolución: tus comprobantes saldrán sin esa leyenda.'
                                  : 'Opcional: no sale en los comprobantes.'}
                          </p>
                        </>
                      )}
                      <ul className="mt-1.5 list-disc pl-5 text-xs text-slate-700">{c.efectos.map((e) => <li key={e}>{e}</li>)}</ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {paso === 5 && regimen && contabilidad && (
          <section>
            <h2 className="text-lg font-semibold">5 · Revisa y confirma</h2>
            <p className="text-sm text-gray-500">Esto quedará en <b>Configuración fiscal</b>. Puedes ajustarlo cuando quieras.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Contribuyente</p>
                <p className="mt-1 font-bold">{razonSocial}</p>
                <p className="text-sm text-slate-600">{cat.ok ? cat.texto : ''} · {formaElegida?.t}</p>
              </div>
              <div className="rounded-xl border p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Régimen sugerido</p>
                <p className="mt-1 font-bold">{regimen.texto}</p>
                <p className="text-sm text-slate-600">{regimen.motivo}</p>
              </div>
              <div className="rounded-xl border p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Obligado a llevar contabilidad</p>
                <p className="mt-1 font-bold">
                  {contabilidad.texto}
                  {contabilidad.verificar && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">verificar</span>}
                </p>
                <p className="text-sm text-slate-600">{contabilidad.motivo}</p>
              </div>
              <div className="rounded-xl border p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Calificaciones</p>
                <p className="mt-1 font-bold">{CALIFICACIONES.filter((c) => calif[c.id]).map((c) => c.t).join(', ') || 'Ninguna'}</p>
                <p className="text-sm text-slate-600">Se pueden cambiar en Configuración fiscal.</p>
              </div>
              <div className="rounded-xl border p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">En tus comprobantes</p>
                {leyendas(regimen.id, calif, resoluciones).map((l) => (
                  <div key={l} className="mt-1.5 rounded-lg border bg-slate-50 px-2.5 py-1.5 font-mono text-xs">{l}</div>
                ))}
                <p className="mt-1.5 text-sm text-slate-600">Siempre se agrega <b>«RUC Proveedor»</b> (exigido por el SRI desde sep-2026).</p>
              </div>
              <div className="rounded-xl border p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Tus obligaciones principales</p>
                <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                  {obligacionesPrincipales(regimen.id, calif).map((o) => <li key={o}>{o}</li>)}
                </ul>
              </div>
            </div>
            <Aviso tono="warn">
              Es una <b>sugerencia</b> según tus respuestas. El régimen y las calificaciones los asigna el SRI: <b>verifica tu RUC</b> en SRI en línea antes de emitir tu primera factura.
            </Aviso>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
              Revisé mi RUC y los datos coinciden
            </label>
          </section>
        )}

        {error && <Aviso tono="error">{error}</Aviso>}

        <div className="mt-6 flex items-center justify-between border-t pt-4">
          {paso > 1 ? (
            <Button variant="outline" onClick={() => setPaso(paso - 1)}>← Atrás</Button>
          ) : desdeOnboarding ? (
            <Link href="/dashboard" className="text-sm text-slate-500 underline-offset-2 hover:underline">Omitir por ahora</Link>
          ) : (
            <Link href="/configuracion-fiscal" className="text-sm text-slate-500 underline-offset-2 hover:underline">Volver</Link>
          )}
          {paso < 5 ? (
            <Button disabled={!pasoValido} onClick={() => setPaso(paso + 1)}>Siguiente →</Button>
          ) : (
            <Button disabled={!pasoValido || guardando} onClick={guardar}>
              {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar configuración
            </Button>
          )}
        </div>
        {paso === 1 && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
            <Info className="h-3.5 w-3.5" /> Basado en la clasificación del SRI por naturaleza legal, régimen y catastros.
          </p>
        )}
      </div>
    </div>
  );
}
