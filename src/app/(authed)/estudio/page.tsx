'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import type { AgendaItem, PortfolioRow, Status } from '@/lib/portfolio';

/** Vista para estudios contables (ítem 52, prototipo p52 aprobado). */

type Payload = { hoy: string; empresas: PortfolioRow[]; agenda: AgendaItem[]; total: number; recortadas: boolean; maximo: number };

const TONO: Record<Status['tone'], string> = {
  ok: 'bg-green-100 text-green-800',
  warn: 'bg-amber-100 text-amber-800',
  bad: 'bg-red-100 text-red-800',
  mut: 'bg-slate-100 text-slate-600',
  info: 'bg-blue-100 text-blue-800',
};
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const Pill = ({ s }: { s: Status }) => <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${TONO[s.tone]}`}>{s.label}</span>;
const dias = (hoy: string, f: string) => Math.round((Date.parse(`${f}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000);
const fecha = (f: string) => f.split('-').reverse().join('/');

type Filtro = 'todas' | 'semana' | 'pendientes' | 'plan';

export default function EstudioPage() {
  const { user, refreshUserProfile } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [cargando, setCargando] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [q, setQ] = useState('');
  const [entrando, setEntrando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    if (!user) return;
    setCargando(true);
    try {
      const res = await fetch('/api/estudio', { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar la cartera.');
      setData(body);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Mi estudio', description: error?.message });
    } finally {
      setCargando(false);
    }
  }, [user, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const hoy = data?.hoy ?? '';
  const filtros: [Filtro, string, (e: PortfolioRow) => boolean][] = useMemo(
    () => [
      ['todas', 'Todas', () => true],
      ['semana', 'Vence en 7 días', (e) => !!e.proximo && dias(hoy, e.proximo.vence) <= 7],
      ['pendientes', 'Con pendientes', (e) => e.pendientes.length > 0],
      ['plan', 'Plan por vencer o vencido', (e) => e.plan.tone !== 'ok'],
    ],
    [hoy]
  );
  const empresas = data?.empresas ?? [];
  const visibles = useMemo(() => {
    const f = filtros.find((x) => x[0] === filtro)![2];
    const term = q.trim().toLowerCase();
    return empresas.filter(f).filter((e) => !term || `${e.nombre} ${e.ruc}`.toLowerCase().includes(term));
  }, [empresas, filtro, filtros, q]);

  const entrar = async (companyId: string) => {
    if (!user) return;
    setEntrando(companyId);
    try {
      const res = await fetch('/api/company/select', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cambiar de empresa.');
      await refreshUserProfile();
      router.push('/dashboard');
      router.refresh();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se pudo entrar', description: error?.message });
      setEntrando(null);
    }
  };

  const excel = async () => {
    if (!data) return;
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet('Cartera');
    s.addRow([`Cartera de clientes · ${fecha(data.hoy)}`]).font = { bold: true };
    s.addRow(['«IVA» y «103» reflejan lo registrado en ContabFlow, no lo que consta en el SRI.']);
    s.addRow([]);
    s.addRow(['Empresa', 'RUC', 'Rol', 'Próximo vencimiento', 'Fecha', 'IVA (104)', 'Retenciones (103)', 'Nómina', 'Pendientes', 'Firma', 'Plan']).font = { bold: true };
    data.empresas.forEach((e) =>
      s.addRow([e.nombre, e.ruc, e.rol, e.proximo?.titulo ?? '', e.proximo ? fecha(e.proximo.vence) : '', e.iva.label, e.retenciones.label, e.nomina.label, e.pendientes.join('; '), e.firma.label, e.plan.label])
    );
    s.getColumn(1).width = 36;
    s.getColumn(4).width = 44;
    s.getColumn(9).width = 48;
    await downloadWorkbook(wb, `cartera-${data.hoy}.xlsx`);
  };

  const agendaPorDia = useMemo(() => {
    const m = new Map<string, AgendaItem[]>();
    for (const a of data?.agenda ?? []) m.set(a.fecha, [...(m.get(a.fecha) ?? []), a]);
    return [...m.entries()];
  }, [data]);

  const k7 = data?.agenda.filter((a) => a.diasRestantes <= 7) ?? [];
  const conPendientes = empresas.filter((e) => e.pendientes.length > 0).length;
  const firmas = empresas.filter((e) => e.firma.tone === 'warn' || e.firma.tone === 'bad').length;
  const planes = empresas.filter((e) => e.plan.tone !== 'ok').length;

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Mi estudio · Cartera de clientes</h1>
            <p className="text-sm text-muted-foreground">
              {data ? `${empresas.length} empresas donde eres contador, administrador o dueño · calculado al abrir` : 'Calculando…'}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={excel} disabled={!empresas.length}>
            <Download className="mr-2 h-4 w-4" /> Exportar Excel
          </Button>
          <Button className="bg-[#1e61f0] hover:bg-[#1e61f0]/90" onClick={() => void cargar()} disabled={cargando}>
            <RefreshCw className={`mr-2 h-4 w-4 ${cargando ? 'animate-spin' : ''}`} /> Actualizar
          </Button>
        </div>
      </header>

      <main className="flex-1 space-y-4 overflow-auto p-4 sm:p-6">
        {data?.recortadas ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Tienes acceso a {data.total} empresas; esta vista muestra las primeras {data.maximo}.
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Empresas', String(empresas.length), planes ? `${planes} con plan por vencer o vencido` : 'planes al día', ''],
            ['Vencen en 7 días', String(k7.length), `declaraciones de ${new Set(k7.map((a) => a.empresaId)).size} empresas`, 'text-red-700'],
            ['Con pendientes', String(conPendientes), 'facturas sin autorizar, rol sin aprobar…', 'text-amber-700'],
            ['Firmas por revisar', String(firmas), 'vencen en 30 días, vencidas o sin verificar', ''],
          ].map(([l, v, t, c]) => (
            <div key={l} className="rounded-xl border bg-card p-4">
              <div className="text-xs text-muted-foreground">{l}</div>
              <div className={`mt-1 text-2xl font-extrabold tabular-nums ${c}`}>{data ? v : '—'}</div>
              <div className="text-xs text-muted-foreground">{t}</div>
            </div>
          ))}
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-[300px_1fr]">
          <Card>
            <CardContent className="p-4">
              <h3 className="mb-2 text-sm font-semibold">Agenda de vencimientos · 30 días</h3>
              {agendaPorDia.map(([f, items]) => {
                const d = dias(hoy, f);
                const [, m, dd] = f.split('-');
                return (
                  <div key={f} className="grid grid-cols-[52px_1fr] gap-2.5 border-b py-2 last:border-0">
                    <div className={`rounded-lg border py-1.5 text-center ${d <= 2 ? 'border-red-200 bg-red-50 text-red-700' : d <= 7 ? 'border-amber-200 bg-amber-50' : 'bg-slate-50'}`}>
                      <b className="block text-lg leading-tight">{Number(dd)}</b>
                      <span className="text-[11px] uppercase text-muted-foreground">{MES[Number(m) - 1]}</span>
                    </div>
                    <div className="space-y-1">
                      {items.map((a) => (
                        <button key={`${a.empresaId}-${a.titulo}`} type="button" className="block text-left text-[12.5px] hover:underline" onClick={() => void entrar(a.empresaId)}>
                          <b>{a.empresa}</b> · <span className="text-muted-foreground">{a.titulo}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {data && !agendaPorDia.length ? <p className="py-4 text-center text-sm text-muted-foreground">Sin vencimientos en los próximos 30 días.</p> : null}
              <p className="mt-2 text-xs text-muted-foreground">Fechas por noveno dígito del RUC de cada empresa, con feriados nacionales.</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                {filtros.map(([k, l, f]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFiltro(k)}
                    className={`rounded-full border px-3 py-1 text-xs ${filtro === k ? 'border-slate-900 bg-slate-900 text-white' : 'bg-background text-slate-700 hover:bg-muted'}`}
                  >
                    {l} ({empresas.filter(f).length})
                  </button>
                ))}
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Buscar empresa o RUC"
                  aria-label="Buscar empresa o RUC"
                  className="ml-auto h-9 w-56 rounded-lg border bg-background px-3 text-sm"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1000px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                      <th className="p-2">Empresa</th>
                      <th className="p-2">Próximo vencimiento</th>
                      <th className="p-2">IVA (104)</th>
                      <th className="p-2">Retenciones (103)</th>
                      <th className="p-2">Nómina</th>
                      <th className="p-2">Pendientes</th>
                      <th className="p-2">Firma · plan</th>
                      <th className="p-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((e) => {
                      const d = e.proximo ? dias(hoy, e.proximo.vence) : null;
                      return (
                        <tr key={e.id} className="border-b align-top">
                          <td className="p-2">
                            <b>{e.nombre}</b>
                            <div className="font-mono text-xs text-muted-foreground">
                              {e.ruc} · {e.rol}
                            </div>
                          </td>
                          <td className="p-2">
                            {e.proximo ? (
                              <>
                                {e.proximo.titulo}
                                <div className="mt-0.5 flex items-center gap-1.5">
                                  <Pill s={{ tone: d! <= 2 ? 'bad' : d! <= 7 ? 'warn' : 'mut', label: d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días` }} />
                                  <span className="text-xs text-muted-foreground">{fecha(e.proximo.vence)}</span>
                                </div>
                              </>
                            ) : (
                              <span className="text-xs text-muted-foreground">Sin vencimientos cercanos (revisa el RUC)</span>
                            )}
                          </td>
                          <td className="p-2">
                            <Pill s={e.iva} />
                          </td>
                          <td className="p-2">
                            <Pill s={e.retenciones} />
                          </td>
                          <td className="p-2">
                            <Pill s={e.nomina} />
                          </td>
                          <td className="p-2">
                            {e.pendientes.length ? (
                              <div className="space-y-0.5">
                                {e.pendientes.map((p) => (
                                  <div key={p} className="text-xs text-muted-foreground">
                                    ⚠ {p}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <Pill s={{ tone: 'ok', label: 'Al día' }} />
                            )}
                          </td>
                          <td className="p-2">
                            <Pill s={e.firma} />
                            <div className="mt-1">
                              <Pill s={e.plan} />
                            </div>
                          </td>
                          <td className="p-2 text-right">
                            <Button size="sm" variant="outline" className="whitespace-nowrap" disabled={entrando === e.id} onClick={() => void entrar(e.id)} aria-label={`Entrar a ${e.nombre}`}>
                              {entrando === e.id ? 'Entrando…' : 'Entrar →'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {data && !visibles.length ? <p className="py-6 text-center text-sm text-muted-foreground">Ninguna empresa en este filtro.</p> : null}
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                «IVA generado» y «103 declarado» dicen lo que se registró en ContabFlow, no lo que consta en el SRI. Si una declaración se presentó por fuera, aparece como
                pendiente hasta que la marques en su módulo.
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
                Solo ves las empresas donde tienes acceso como contador, administrador o dueño. «Entrar» cambia tu empresa activa y te lleva a su Resumen; cada empresa paga
                su propio plan.
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
