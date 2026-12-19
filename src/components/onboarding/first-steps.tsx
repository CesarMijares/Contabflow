'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { openHelp } from '@/lib/help-articles';
import { STEPS, type StepDef, type StepId, type StepState } from '@/lib/onboarding';

/** Guía de primeros pasos en el Resumen (ítem 51, prototipo p51 aprobado). */

type Progress = {
  steps: { id: StepId; state: StepState }[];
  completados: number;
  total: number;
  terminado: boolean;
  siguiente: StepId | null;
  firmaVence: string | null;
  oculta: boolean;
};

const ROAD = 'M60 250 C 160 250, 190 95, 300 95 S 440 250, 540 250 S 660 95, 760 95 S 880 230, 950 230';
const FRAC = [0, 0.21, 0.41, 0.6, 0.8, 1];
const OPCIONALES: Record<string, { x: number; y: number }> = { nomina: { x: 41, y: 12 }, recibidos: { x: 66, y: 86 } };
const RING = 2 * Math.PI * 31;

function Ilustracion({ tipo }: { tipo: StepDef['ilustracion'] }) {
  const tarjeta = (
    <div className="cf-float flex h-[62px] w-[120px] flex-col gap-1.5 rounded-lg bg-white p-2 shadow-[0_6px_18px_rgba(30,97,240,.18)]">
      <i className="block h-[7px] rounded bg-blue-100" />
      <i className="block h-[7px] w-[70%] rounded bg-blue-100" />
      <i className="block h-[7px] w-[45%] rounded bg-indigo-200" />
    </div>
  );
  if (tipo === 'key')
    return (
      <>
        {tarjeta}
        <span className="cf-slide absolute text-3xl">🔑</span>
      </>
    );
  if (tipo === 'stamp')
    return (
      <>
        {tarjeta}
        <span className="cf-stamp absolute right-[24%] top-[20%] rotate-[-12deg] rounded-md border-[3px] border-green-600 px-2 text-[13px] font-black text-green-600">AUTORIZADO</span>
      </>
    );
  if (tipo === 'switch') return <div className="cf-switch relative h-11 w-[120px] rounded-full bg-slate-200" />;
  if (tipo === 'people')
    return (
      <div className="flex">
        {[
          ['C', '#1e61f0'],
          ['A', '#7c4dff'],
          ['+', '#16a34a'],
        ].map(([t, c], i) => (
          <span key={t} className="cf-pop -ml-2.5 grid h-[38px] w-[38px] place-items-center rounded-full border-[3px] border-white text-[13px] font-extrabold text-white" style={{ background: c, animationDelay: `${i * 0.2}s` }}>
            {t}
          </span>
        ))}
      </div>
    );
  if (tipo === 'bars')
    return (
      <div className="flex h-14 items-end gap-1.5">
        {[0, 0.2, 0.4, 0.6].map((d) => (
          <i key={d} className="cf-grow block w-3.5 rounded-t bg-gradient-to-b from-violet-500 to-[#1e61f0]" style={{ animationDelay: `${d}s` }} />
        ))}
      </div>
    );
  return tarjeta;
}

function confetti() {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('div');
  c.className = 'cf-confetti pointer-events-none fixed inset-0 z-[60]';
  const colores = ['#1e61f0', '#7c4dff', '#16a34a', '#f59e0b', '#ec4899'];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.left = `${Math.random() * 100}vw`;
    p.style.background = colores[i % 5];
    p.style.animationDelay = `${Math.random() * 0.4}s`;
    c.appendChild(p);
  }
  document.body.appendChild(c);
  setTimeout(() => c.remove(), 2200);
}

export function FirstSteps() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const [data, setData] = useState<Progress | null>(null);
  const [sel, setSel] = useState<StepId | null>(null);
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({});
  const [roadLen, setRoadLen] = useState(0);
  const pathRef = useRef<SVGPathElement>(null);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    try {
      const res = await fetch(`/api/onboarding?companyId=${encodeURIComponent(companyId)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      if (!res.ok) return;
      const body: Progress = await res.json();
      setData(body);
      setSel((s) => s ?? body.siguiente ?? 'empresa');
      // Celebración si avanzó desde la última visita (por empresa, en este navegador).
      const key = `contabflow-primeros-pasos-${companyId}`;
      let antes: number | null = null;
      try {
        antes = Number(window.localStorage.getItem(key) ?? 'NaN');
        window.localStorage.setItem(key, String(body.completados));
      } catch {
        /* sin almacenamiento */
      }
      if (antes !== null && Number.isFinite(antes) && body.completados > antes) {
        confetti();
        const sig = STEPS.find((s) => s.id === body.siguiente);
        toast({ title: body.terminado ? '¡Terminaste la guía!' : '¡Avanzaste en tu guía!', description: body.terminado ? 'Ya facturas en producción con todo configurado.' : `Siguiente: ${sig?.titulo ?? ''}.` });
      }
    } catch {
      /* La guía no debe romper el Resumen. */
    }
  }, [user, companyId, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!path || !data) return;
    const L = path.getTotalLength();
    setRoadLen(L);
    const p: Record<string, { x: number; y: number }> = {};
    STEPS.filter((s) => !s.opcional).forEach((s, i) => {
      const pt = path.getPointAtLength(L * FRAC[i]);
      p[s.id] = { x: pt.x / 10, y: pt.y / 3.6 };
    });
    setPos({ ...p, ...OPCIONALES });
  }, [data]);

  const ocultar = async (oculta: boolean) => {
    if (!user) return;
    await fetch('/api/onboarding', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, oculta }),
    }).catch(() => undefined);
    setData((d) => (d ? { ...d, oculta } : d));
    if (oculta) toast({ title: 'Guía oculta', description: 'Puedes volver a mostrarla desde Ayuda › Primeros pasos.' });
  };

  if (!data || data.oculta) return null;

  const estado = new Map(data.steps.map((s) => [s.id, s.state]));
  const paso = STEPS.find((s) => s.id === sel) ?? STEPS[0];
  const st = estado.get(paso.id) ?? 'next';
  const idxCur = STEPS.filter((s) => !s.opcional).findIndex((s) => estado.get(s.id) === 'cur');
  const avance = idxCur < 0 ? 1 : FRAC[idxCur];
  const chip: Record<StepState, [string, string]> = {
    done: ['bg-green-100 text-green-800', '✓ Hecho'],
    cur: ['bg-blue-100 text-blue-800', '● Siguiente paso'],
    next: ['bg-slate-100 text-slate-600', 'Pendiente'],
    opt: ['bg-violet-100 text-violet-800', 'Opcional'],
    'opt-done': ['bg-green-100 text-green-800', '✓ Hecho (opcional)'],
  };

  return (
    <section className="rounded-2xl border bg-card p-5" aria-label="Guía de primeros pasos">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">{data.terminado ? '¡Ya facturas en producción!' : 'Tu camino a la primera factura autorizada'}</h2>
          <p className="text-sm text-muted-foreground">
            {data.terminado
              ? 'Completaste la guía. Quedan los desvíos opcionales, si los necesitas.'
              : 'Cada paso se marca solo cuando ContabFlow detecta que lo hiciste. Toca uno para ver qué falta.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => void ocultar(true)}>
            Ocultar guía
          </Button>
          <div className="relative h-[74px] w-[74px]" title={`${data.completados} de ${data.total} pasos`}>
            <svg width="74" height="74" className="-rotate-90">
              <circle cx="37" cy="37" r="31" stroke="#e2e8f0" strokeWidth="8" fill="none" />
              <circle
                className="cf-ring"
                cx="37"
                cy="37"
                r="31"
                stroke="url(#cf-ring-grad)"
                strokeWidth="8"
                fill="none"
                strokeLinecap="round"
                strokeDasharray={RING}
                strokeDashoffset={RING * (1 - data.completados / data.total)}
              />
              <defs>
                <linearGradient id="cf-ring-grad">
                  <stop offset="0" stopColor="#1e61f0" />
                  <stop offset="1" stopColor="#7c4dff" />
                </linearGradient>
              </defs>
            </svg>
            <b className="absolute inset-0 grid place-items-center text-[15px]">
              {data.completados}/{data.total}
            </b>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        <div
          className="relative h-[360px] overflow-hidden rounded-xl border border-slate-100"
          style={{ background: 'radial-gradient(circle at 12% 20%,#eef4ff 0,transparent 40%),radial-gradient(circle at 85% 80%,#f3edff 0,transparent 45%),#fbfcff' }}
        >
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1000 360" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="cf-road-grad" x1="0" x2="1">
                <stop offset="0" stopColor="#16a34a" />
                <stop offset=".6" stopColor="#1e61f0" />
                <stop offset="1" stopColor="#7c4dff" />
              </linearGradient>
            </defs>
            <path ref={pathRef} d={ROAD} fill="none" stroke="#e2e8f0" strokeWidth="10" strokeLinecap="round" />
            <path
              className="cf-road-done"
              d={ROAD}
              fill="none"
              stroke="url(#cf-road-grad)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={roadLen || 1}
              strokeDashoffset={(roadLen || 1) * (1 - avance)}
            />
            <path d={ROAD} fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="2 14" strokeLinecap="round" opacity=".9" />
          </svg>
          <div className="absolute right-4 top-3 text-xs text-muted-foreground">🏁 Lista para facturar en producción</div>
          {STEPS.map((s, i) => {
            const p = pos[s.id];
            if (!p) return null;
            const state = estado.get(s.id) ?? 'next';
            const up = !s.opcional && p.y > 55;
            const dot =
              state === 'done' || state === 'opt-done'
                ? 'bg-green-600 text-white'
                : state === 'cur'
                  ? 'cf-pulse bg-[#1e61f0] text-white'
                  : state === 'opt'
                    ? 'border-2 border-dashed border-violet-300 bg-white text-violet-600'
                    : 'border-slate-300 bg-white text-slate-500';
            return (
              <button
                key={s.id}
                type="button"
                aria-label={`${s.titulo}: ${chip[state][1]}`}
                onClick={() => setSel(s.id)}
                className={`group absolute flex w-[110px] -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 ${up ? 'flex-col-reverse' : 'flex-col'}`}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
              >
                <span
                  className={`grid h-11 w-11 place-items-center rounded-full border-[3px] border-white text-[15px] font-extrabold shadow-[0_4px_14px_rgba(15,23,42,.12)] transition-transform group-hover:scale-110 ${dot} ${sel === s.id ? 'scale-110' : ''}`}
                >
                  {state === 'done' || state === 'opt-done' ? '✓' : s.opcional ? '+' : i + 1}
                </span>
                <span className={`rounded-md px-1.5 py-0.5 text-center text-[11.5px] font-semibold leading-tight ${sel === s.id ? 'bg-slate-900 text-white' : 'bg-white/85 text-slate-900'}`}>
                  {s.titulo}
                </span>
              </button>
            );
          })}
        </div>

        <div key={paso.id} className="cf-in flex min-h-[360px] flex-col gap-3 rounded-xl border bg-background p-4">
          <div className="flex items-center justify-between">
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${chip[st][0]}`}>{chip[st][1]}</span>
            <span className="text-xs text-muted-foreground">⏱ {paso.minutos} min</span>
          </div>
          <h3 className="text-[17px] font-semibold">{paso.titulo}</h3>
          <div className="relative grid h-24 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-blue-50 to-violet-50">
            <Ilustracion tipo={paso.ilustracion} />
          </div>
          <p className="text-[13.5px] leading-relaxed text-slate-700">{paso.descripcion}</p>
          <div className="rounded-lg border border-green-200 bg-green-50 p-2 text-xs text-green-900">
            {paso.comoSeDetecta}
            {paso.id === 'firma' && data.firmaVence ? ` Tu firma vence el ${data.firmaVence}.` : ''}
          </div>
          <div className="mt-auto flex flex-wrap gap-2">
            <Button asChild className="bg-[#1e61f0] hover:bg-[#1e61f0]/90">
              <Link href={paso.ruta}>Ir a {paso.rutaNombre} →</Link>
            </Button>
            <Button variant="outline" onClick={() => openHelp(paso.articulo)}>
              ¿Cómo se hace?
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Para volver a mostrar la guía desde Ayuda. */
export function useShowFirstSteps() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  return useCallback(async () => {
    if (!user || !companyId) return false;
    const res = await fetch('/api/onboarding', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, oculta: false }),
    }).catch(() => null);
    return !!res?.ok;
  }, [user, companyId]);
}
