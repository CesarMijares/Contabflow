'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { MILESTONES, type Health, type Segment, type UsageReport, type UsageRow } from '@/lib/usage';

/** Analítica de uso (ítem 58, prototipo p58 aprobado). Solo administradores de la plataforma. */

const SEGMENTOS: { id: Segment; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'piloto', label: 'Piloto «Fundadores»' },
  { id: 'prueba', label: 'En prueba' },
  { id: 'pagando', label: 'Pagando' },
];
const PERIODOS = [7, 30, 90] as const;
const SALUD: Record<Health, { label: string; cls: string }> = {
  activa: { label: 'Activa', cls: 'bg-green-100 text-green-800' },
  nueva: { label: 'Nueva', cls: 'bg-blue-100 text-blue-800' },
  en_riesgo: { label: 'En riesgo', cls: 'bg-amber-100 text-amber-800' },
  dormida: { label: 'Dormida', cls: 'bg-red-100 text-red-800' },
};
const PLAN: Record<string, string> = { trial: 'Prueba', basic: 'Básico', pro: 'Profesional', enterprise: 'Empresarial' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const fechaCorta = (day?: string | null) => (day ? `${Number(day.slice(8, 10))} ${MESES[Number(day.slice(5, 7)) - 1]}` : '—');
function haceDias(day: string | null, hoy: string) {
  if (!day) return 'nunca';
  const d = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 864e5);
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
}
function celda(pct: number | null) {
  if (pct === null) return 'bg-slate-50 text-slate-400';
  if (pct >= 90) return 'bg-blue-600 text-white';
  if (pct >= 70) return 'bg-blue-500 text-white';
  if (pct >= 50) return 'bg-blue-300';
  if (pct >= 25) return 'bg-blue-200';
  return 'bg-blue-50';
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
    >
      {children}
    </button>
  );
}

function Hitos({ n }: { n: number }) {
  return (
    <div className="flex gap-0.5" aria-label={`${n} de 6 hitos`}>
      {Array.from({ length: 6 }, (_, i) => (
        <i key={i} className={`h-3 w-3 rounded-[3px] ${i < n ? 'bg-blue-600' : 'bg-slate-200'}`} />
      ))}
    </div>
  );
}

function Detalle({ fila, hoy, onCopy }: { fila: UsageRow; hoy: string; onCopy: (t: string) => void }) {
  return (
    <div className="rounded-xl border p-4">
      <h3 className="font-semibold">{fila.nombre}</h3>
      <p className="mb-3 text-sm text-muted-foreground">
        {PLAN[fila.plan] ?? fila.plan} · {fila.origin ? `Piloto · ${fila.origin}` : 'Registro directo'} · último ingreso {haceDias(fila.lastActiveDay, hoy)}
      </p>
      <ol className="ml-1.5 border-l-2 border-slate-200 pl-4">
        {MILESTONES.map((m) => {
          const dia = fila.milestones[m.key];
          return (
            <li key={m.key} className="relative py-1 text-sm">
              <span className={`absolute -left-[21px] top-2.5 h-2.5 w-2.5 rounded-full ${dia ? 'bg-blue-600' : 'bg-slate-200'}`} />
              {m.label}
              <span className="ml-2 text-xs text-muted-foreground">{dia ? fechaCorta(dia) : 'pendiente'}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">{fila.motivo}</p>
      {fila.ownerEmail && (
        <Button variant="outline" size="sm" className="mt-3" onClick={() => onCopy(fila.ownerEmail!)}>
          Copiar correo del dueño
        </Button>
      )}
      {fila.sugerencia && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Sugerencia: {fila.sugerencia}</div>}
    </div>
  );
}

export default function AnaliticaUsoPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [periodo, setPeriodo] = useState<number>(30);
  const [segmento, setSegmento] = useState<Segment>('todas');
  const [filtro, setFiltro] = useState<'todas' | 'en_riesgo' | 'dormida'>('todas');
  const [report, setReport] = useState<UsageReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<string | null>(null);

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}` }), [user]);
  const query = `periodo=${periodo}&segmento=${segmento}`;

  const cargar = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/uso?${query}`, { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) {
        router.replace('/dashboard');
        return;
      }
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar.');
      setReport(body);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Analítica de uso', description: error?.message });
    } finally {
      setLoading(false);
    }
  }, [user, headers, query, router, toast]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) void cargar();
  }, [isLoading, user, router, cargar]);

  const exportar = async () => {
    try {
      const res = await fetch(`/api/admin/uso?${query}&formato=csv`, { headers: await headers() });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo exportar.');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `uso-contabflow-${report?.hoy ?? 'hoy'}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Exportar', description: error?.message });
    }
  };

  const copiar = (texto: string) => {
    void navigator.clipboard?.writeText(texto).then(() => toast({ title: 'Correo copiado' }));
  };

  const filas = useMemo(() => (report?.filas ?? []).filter((f) => filtro === 'todas' || f.salud === filtro), [report, filtro]);
  const elegida = filas.find((f) => f.companyId === sel) ?? filas.find((f) => f.salud === 'en_riesgo') ?? filas[0] ?? null;
  const k = report?.kpis;
  const diferencia = k ? k.activas7 - k.activasSemanaAnterior : 0;
  const caida = report?.embudo.steps.find((s) => s.key === report.embudo.mayorCaida);
  const anterior = caida ? report!.embudo.steps[report!.embudo.steps.indexOf(caida) - 1] : null;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-card px-6 py-5">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">Panel administrativo</p>
            <h1 className="font-headline text-2xl font-semibold">Analítica de uso</h1>
            <p className="text-sm text-muted-foreground">Solo para administradores de la plataforma. Sin montos, RUC ni nombres de clientes.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {SEGMENTOS.filter((s) => s.id !== 'piloto' || report?.hayPiloto).map((s) => (
              <Chip key={s.id} on={segmento === s.id} onClick={() => setSegmento(s.id)}>
                {s.label}
              </Chip>
            ))}
            <span className="w-2" />
            {PERIODOS.map((p) => (
              <Chip key={p} on={periodo === p} onClick={() => setPeriodo(p)}>
                {p} días
              </Chip>
            ))}
            <Button variant="outline" size="sm" onClick={() => void exportar()} disabled={!report}>
              <Download className="mr-2 h-4 w-4" />
              Exportar CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => void cargar()} disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Actualizar
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/admin/billing">Billing</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-6">
        {!report ? (
          <div className="flex items-center gap-2 rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando la analítica…
          </div>
        ) : (
          <>
            <section className="rounded-2xl border bg-card p-5">
              <div className="mb-4 grid gap-3 md:grid-cols-4">
                <div className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">Empresas activas (entraron en 7 días)</p>
                  <p className="mt-1 text-2xl font-extrabold">
                    {k!.activas7} <span className="text-sm font-semibold text-muted-foreground">/ {k!.total}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {k!.total ? Math.round((k!.activas7 / k!.total) * 100) : 0} % · {diferencia === 0 ? 'igual que' : `${Math.abs(diferencia)} ${diferencia > 0 ? 'más' : 'menos'} que`} la semana pasada
                  </p>
                </div>
                <div className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">Tiempo al primer valor (mediana)</p>
                  <p className="mt-1 text-2xl font-extrabold">{k!.medianaPrimerValor === null ? '—' : `${k!.medianaPrimerValor} ${k!.medianaPrimerValor === 1 ? 'día' : 'días'}`}</p>
                  <p className="text-xs text-muted-foreground">de crear la empresa a importar compras o generar una declaración ({k!.conPrimerValor} empresas)</p>
                </div>
                <div className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">En riesgo</p>
                  <p className="mt-1 text-2xl font-extrabold text-amber-700">{k!.enRiesgo}</p>
                  <p className="text-xs text-muted-foreground">7 a 13 días sin entrar, o sin firma al día 5 · {k!.dormidas} dormidas</p>
                </div>
                <div className="rounded-xl border p-4">
                  <p className="text-xs text-muted-foreground">Prueba → pago</p>
                  <p className="mt-1 text-2xl font-extrabold">
                    {k!.pruebasPagadas} de {k!.pruebasTerminadas}
                  </p>
                  <p className="text-xs text-muted-foreground">empresas cuya prueba terminó en el periodo</p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
                <div>
                  <h2 className="mb-3 text-sm font-semibold">
                    Embudo de activación <span className="font-mono text-xs font-normal text-muted-foreground">· {report.embudo.creadas} empresas creadas en los últimos {report.periodo} días</span>
                  </h2>
                  {report.embudo.creadas === 0 ? (
                    <p className="text-sm text-muted-foreground">No se crearon empresas en este periodo.</p>
                  ) : (
                    <div className="space-y-2">
                      {report.embudo.steps.map((s) => (
                        <div key={s.key}>
                          {caida?.key === s.key && anterior && (
                            <p className="mb-1 text-xs text-amber-700 sm:pl-[220px]">
                              ▼ Aquí se pierde la mayor parte: {anterior.count - s.count} {anterior.count - s.count === 1 ? 'empresa no llega' : 'empresas no llegan'} a «{s.label.toLowerCase()}».
                            </p>
                          )}
                          <div className="grid grid-cols-[150px_1fr_56px] items-center gap-2 text-sm sm:grid-cols-[210px_1fr_64px]">
                            <span>{s.label}</span>
                            <div className="h-6 overflow-hidden rounded-md bg-slate-100">
                              <i className="block h-full rounded-md bg-gradient-to-r from-blue-600 to-violet-600" style={{ width: `${s.pct}%` }} />
                            </div>
                            <span className="text-right font-bold">
                              {s.count}
                              <span className="block text-[11px] font-normal text-muted-foreground">{s.pct} %</span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <h2 className="mb-3 text-sm font-semibold">
                    Retención semanal por cohorte <span className="font-mono text-xs font-normal text-muted-foreground">· % que volvió a entrar</span>
                  </h2>
                  <table className="w-full text-center text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-[11px] uppercase text-muted-foreground">
                        <th className="p-2 text-left">Semana de alta</th>
                        <th className="p-2">Emp.</th>
                        {[1, 2, 3, 4].map((w) => (
                          <th key={w} className="p-2">S{w}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.cohortes.map((c) => (
                        <tr key={c.semana} className="border-b border-slate-100">
                          <td className="p-2 text-left">{fechaCorta(c.semana)}</td>
                          <td className="p-2">{c.empresas}</td>
                          {c.semanas.map((v, i) => (
                            <td key={i} className={`p-2 ${c.empresas ? celda(v) : 'text-slate-400'}`}>
                              {v === null ? '—' : v}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
                    S1 es la primera semana desde que se creó cada empresa. Cuenta como «volvió» si alguien de la empresa entró al menos una vez esa semana. Se registra una vez por persona y por día, no cada clic.
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border bg-card p-5">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Salud por empresa</h2>
                  <p className="text-sm text-muted-foreground">Haz clic en una fila para ver su línea de tiempo. Hitos: datos · firma · factura · compras · declaración · pago</p>
                </div>
                <div className="flex gap-2">
                  <Chip on={filtro === 'todas'} onClick={() => setFiltro('todas')}>Todas</Chip>
                  <Chip on={filtro === 'en_riesgo'} onClick={() => setFiltro('en_riesgo')}>En riesgo</Chip>
                  <Chip on={filtro === 'dormida'} onClick={() => setFiltro('dormida')}>Dormidas</Chip>
                </div>
              </div>
              {filas.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay empresas en este filtro.</p>
              ) : (
                <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-slate-50 text-left text-[11px] uppercase text-muted-foreground">
                          <th className="p-2">Empresa</th>
                          <th className="p-2">Plan</th>
                          <th className="p-2">Origen</th>
                          <th className="p-2">Último ingreso</th>
                          <th className="p-2">Hitos</th>
                          <th className="p-2">Acciones {report.periodo} d</th>
                          <th className="p-2">Salud</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filas.map((f) => (
                          <tr
                            key={f.companyId}
                            onClick={() => setSel(f.companyId)}
                            className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${elegida?.companyId === f.companyId ? 'bg-blue-50' : ''}`}
                          >
                            <td className="p-2 font-semibold">{f.nombre}</td>
                            <td className="p-2">{PLAN[f.plan] ?? f.plan}</td>
                            <td className="p-2 font-mono text-xs text-muted-foreground">{f.origin ? `Piloto · ${f.origin}` : 'Registro directo'}</td>
                            <td className="p-2">{haceDias(f.lastActiveDay, report.hoy)}</td>
                            <td className="p-2"><Hitos n={f.hitos} /></td>
                            <td className="p-2">{f.acciones}</td>
                            <td className="p-2">
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${SALUD[f.salud].cls}`}>{SALUD[f.salud].label}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {elegida && <Detalle fila={elegida} hoy={report.hoy} onCopy={copiar} />}
                </div>
              )}
            </section>

            <section className="rounded-2xl border bg-card p-5 text-sm">
              <h2 className="mb-3 font-semibold">Qué se registra y qué no</h2>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <p className="font-semibold">Sí se registra</p>
                  <ul className="ml-4 list-disc leading-7">
                    <li>El tipo de acción: factura autorizada, compras importadas, 104 generado…</li>
                    <li>La empresa y el usuario por su identificador interno, y el día</li>
                    <li>Un registro de ingreso por persona y por día</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold">Nunca se registra</p>
                  <ul className="ml-4 list-disc leading-7">
                    <li>Montos, RUC, nombres de clientes o proveedores, claves de acceso</li>
                    <li>El contenido de facturas, asientos o declaraciones</li>
                    <li>Nada se envía a terceros: queda en Firestore</li>
                    <li>Los registros diarios se borran a los 13 meses</li>
                  </ul>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
