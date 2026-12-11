'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { hoyEcuador } from '@/lib/fecha-ecuador';

/** Centros de costo: catálogo y Estado de Resultados por centro (prototipo 42 aprobado). */

type Center = { id: string; code: string; name: string; active: boolean; lines: number };
type Report = {
  from: string;
  to: string;
  columns: Array<{ id: string; code: string; name: string }>;
  rows: Array<{ accountId: string; code: string; name: string; type: 'INCOME' | 'EXPENSE'; byCenter: Record<string, number>; total: number }>;
  totals: Record<string, { incomes: number; expenses: number; result: number }>;
};

const money = (n: number) => (Math.abs(n) < 0.005 ? '—' : n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export default function CentrosCostoPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const hoy = hoyEcuador();

  const [centers, setCenters] = useState<Center[]>([]);
  const [required, setRequired] = useState(false);
  const [defaults, setDefaults] = useState({ sales: '', purchases: '' });
  const [nuevo, setNuevo] = useState<{ code: string; name: string } | null>(null);
  const [editando, setEditando] = useState<{ id: string; name: string } | null>(null);
  const [from, setFrom] = useState(`${hoy.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(hoy);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    const res = await fetch(`/api/centros-costo?companyId=${encodeURIComponent(companyId)}`, { headers: await headers() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast({ variant: 'destructive', title: 'Centros de costo', description: data.error });
      return;
    }
    setCenters(data.centers ?? []);
    setRequired(Boolean(data.required));
    setDefaults({ sales: data.defaults?.sales ?? '', purchases: data.defaults?.purchases ?? '' });
  }, [user, companyId, headers, toast]);

  const cargarReporte = useCallback(async () => {
    if (!user || !companyId || !from || !to || from > to) return;
    const res = await fetch(`/api/reports/centros-costo?companyId=${encodeURIComponent(companyId)}&from=${from}&to=${to}`, { headers: await headers() });
    const data = await res.json().catch(() => ({}));
    setReport(res.ok ? data : null);
  }, [user, companyId, from, to, headers]);

  useEffect(() => {
    void cargar();
  }, [cargar]);
  useEffect(() => {
    void cargarReporte();
  }, [cargarReporte, centers]);

  const llamar = async (method: 'POST' | 'PATCH' | 'DELETE', body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      const res = await fetch('/api/centros-costo', { method, headers: await headers(), body: JSON.stringify({ companyId, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast({ title: ok });
      await cargar();
      return true;
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const exportar = async () => {
    if (!report) return;
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Por centro de costo');
    sheet.addRow([`Estado de resultados por centro de costo · ${report.from} a ${report.to}`]).font = { bold: true };
    sheet.addRow([]);
    sheet.addRow(['Código', 'Cuenta', ...report.columns.map((c) => c.name), 'Total']).font = { bold: true };
    for (const r of report.rows) sheet.addRow([r.code, r.name, ...report.columns.map((c) => r.byCenter[c.id] || null), r.total]);
    sheet.addRow([]);
    for (const [label, key] of [
      ['Ingresos', 'incomes'],
      ['Costos y gastos', 'expenses'],
      ['Resultado', 'result'],
    ] as const) {
      sheet.addRow(['', label, ...report.columns.map((c) => report.totals[c.id]?.[key] ?? 0), report.totals.total?.[key] ?? 0]).font = { bold: true };
    }
    sheet.getColumn(2).width = 36;
    for (let c = 3; c <= report.columns.length + 3; c += 1) sheet.getColumn(c).numFmt = '#,##0.00';
    await downloadWorkbook(wb, `resultados-por-centro-${report.from}-${report.to}.xlsx`);
  };

  const ingresos = report?.rows.filter((r) => r.type === 'INCOME') ?? [];
  const gastos = report?.rows.filter((r) => r.type === 'EXPENSE') ?? [];

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex min-h-16 shrink-0 items-center gap-4 border-b bg-card px-4 py-2 sm:px-6">
        <SidebarTrigger className="md:hidden" />
        <div>
          <h1 className="font-headline text-xl font-semibold sm:text-2xl">Centros de costo</h1>
          <p className="text-sm text-muted-foreground">Sucursales, proyectos o áreas para ver el resultado de cada una</p>
        </div>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6">
        <div className="mx-auto max-w-7xl space-y-5">
          <div className="grid gap-5 lg:grid-cols-[420px_minmax(0,1fr)]">
            <Card>
              <CardContent className="space-y-4 p-4 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Catálogo</h2>
                    <p className="text-sm text-muted-foreground">Un centro con movimientos no se borra: se desactiva.</p>
                  </div>
                  <Button size="sm" onClick={() => setNuevo({ code: '', name: '' })}>
                    + Nuevo
                  </Button>
                </div>

                {nuevo ? (
                  <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2 rounded-lg border p-3">
                    <Input placeholder="Código" value={nuevo.code} maxLength={12} onChange={(e) => setNuevo({ ...nuevo, code: e.target.value.toUpperCase() })} />
                    <Input placeholder="Nombre" value={nuevo.name} maxLength={80} onChange={(e) => setNuevo({ ...nuevo, name: e.target.value })} />
                    <div className="col-span-2 flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setNuevo(null)}>
                        Cancelar
                      </Button>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={async () => {
                          if (await llamar('POST', nuevo, `Centro ${nuevo.code} creado`)) setNuevo(null);
                        }}
                      >
                        Guardar
                      </Button>
                    </div>
                  </div>
                ) : null}

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                        <th className="p-2">Código</th>
                        <th className="p-2">Nombre</th>
                        <th className="p-2">Estado</th>
                        <th className="p-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {centers.map((c) => (
                        <tr key={c.id} className="border-b">
                          <td className="p-2 font-mono text-xs">{c.code}</td>
                          <td className="p-2">
                            {editando?.id === c.id ? (
                              <div className="flex gap-1">
                                <Input className="h-8" value={editando.name} maxLength={80} onChange={(e) => setEditando({ ...editando, name: e.target.value })} />
                                <Button
                                  size="sm"
                                  disabled={busy}
                                  onClick={async () => {
                                    if (await llamar('PATCH', { id: c.id, name: editando.name }, 'Centro actualizado')) setEditando(null);
                                  }}
                                >
                                  OK
                                </Button>
                              </div>
                            ) : (
                              <button type="button" className="text-left hover:underline" onClick={() => setEditando({ id: c.id, name: c.name })}>
                                {c.name}
                              </button>
                            )}
                            {c.lines ? <div className="text-xs text-muted-foreground">{c.lines} movimientos</div> : null}
                          </td>
                          <td className="p-2">
                            {c.active ? <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>}
                          </td>
                          <td className="whitespace-nowrap p-2 text-right">
                            <Button variant="ghost" size="sm" disabled={busy} onClick={() => llamar('PATCH', { id: c.id, active: !c.active }, c.active ? 'Centro desactivado' : 'Centro activado')}>
                              {c.active ? 'Desactivar' : 'Activar'}
                            </Button>
                            {!c.lines ? (
                              <Button variant="ghost" size="sm" className="text-red-700" disabled={busy} onClick={() => llamar('DELETE', { id: c.id }, 'Centro borrado')}>
                                Borrar
                              </Button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                      {!centers.length ? (
                        <tr>
                          <td colSpan={4} className="p-4 text-center text-muted-foreground">
                            Crea tu primer centro: por ejemplo «AMB · Matriz Ambato».
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2 border-t pt-4 text-sm">
                  <b>Por defecto</b>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(
                      [
                        ['sales', 'Ventas (facturas, POS, notas de débito)'],
                        ['purchases', 'Compras registradas como gasto'],
                      ] as const
                    ).map(([kind, label]) => (
                      <label key={kind} className="text-xs text-muted-foreground">
                        <span className="mb-1 block">{label}</span>
                        <select
                          className="h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground"
                          value={defaults[kind]}
                          disabled={busy}
                          onChange={async (e) => {
                            const next = { ...defaults, [kind]: e.target.value };
                            const prev = defaults;
                            setDefaults(next);
                            if (!(await llamar('PATCH', { defaults: next }, 'Centro por defecto guardado'))) setDefaults(prev);
                          }}
                        >
                          <option value="">Sin centro por defecto</option>
                          {centers
                            .filter((c) => c.active || c.id === defaults[kind])
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.code} · {c.name}
                                {c.active ? '' : ' (inactivo)'}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Se precarga en cada documento nuevo y puedes cambiarlo antes de guardar. Una nota de crédito usa el centro de la factura que corrige.
                  </p>
                </div>

                <div className="space-y-2 border-t pt-4 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <b>Exigir centro de costo</b>
                      <div className="text-xs text-muted-foreground">En los asientos manuales, las facturas, el POS y las compras de gasto.</div>
                    </div>
                    <Switch checked={required} disabled={busy || !centers.some((c) => c.active)} onCheckedChange={(v) => llamar('PATCH', { required: v }, v ? 'Centro de costo obligatorio' : 'Centro de costo opcional')} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Solo aplica a cuentas de ingresos y gastos (4 y 5). Lo registrado sin centro aparece en la columna «Sin centro» del reporte.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardContent className="space-y-4 p-4 sm:p-6">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Estado de resultados por centro de costo</h2>
                    <p className="text-sm text-muted-foreground">Los centros se asignan en Libro Diario → Nuevo asiento, en cada línea de ingresos o gastos.</p>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <span className="mb-1 block text-xs text-muted-foreground">Desde</span>
                      <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9" />
                    </div>
                    <div>
                      <span className="mb-1 block text-xs text-muted-foreground">Hasta</span>
                      <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9" />
                    </div>
                    <Button variant="outline" onClick={exportar} disabled={!report?.rows.length}>
                      Excel
                    </Button>
                  </div>
                </div>

                {report ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                          <th className="p-2 text-left">Cuenta</th>
                          {report.columns.map((c) => (
                            <th key={c.id} className="p-2 text-right">
                              {c.name}
                            </th>
                          ))}
                          <th className="p-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ['Ingresos', ingresos, 'incomes'] as const,
                          ['Costos y gastos', gastos, 'expenses'] as const,
                        ].map(([titulo, filas, key]) => (
                          <Fragment key={titulo}>
                            <tr className="border-b bg-muted/20 font-semibold">
                              <td className="p-2">{titulo}</td>
                              {report.columns.map((c) => (
                                <td key={c.id} className="p-2 text-right tabular-nums">
                                  {money(report.totals[c.id]?.[key] ?? 0)}
                                </td>
                              ))}
                              <td className="p-2 text-right tabular-nums">{money(report.totals.total?.[key] ?? 0)}</td>
                            </tr>
                            {filas.map((r) => (
                              <tr key={r.accountId} className="border-b">
                                <td className="p-2 pl-6">
                                  <span className="font-mono text-xs text-muted-foreground">{r.code}</span> {r.name}
                                </td>
                                {report.columns.map((c) => (
                                  <td key={c.id} className="p-2 text-right tabular-nums">
                                    {money(r.byCenter[c.id] ?? 0)}
                                  </td>
                                ))}
                                <td className="p-2 text-right tabular-nums">{money(r.total)}</td>
                              </tr>
                            ))}
                          </Fragment>
                        ))}
                        {!report.rows.length ? (
                          <tr>
                            <td colSpan={report.columns.length + 2} className="p-4 text-center text-muted-foreground">
                              Sin ingresos ni gastos en el rango.
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 bg-muted/50 font-semibold">
                          <td className="p-2">Resultado</td>
                          {report.columns.map((c) => {
                            const v = report.totals[c.id]?.result ?? 0;
                            return (
                              <td key={c.id} className={`p-2 text-right tabular-nums ${v < 0 ? 'text-red-700' : v > 0 ? 'text-green-700' : ''}`}>
                                {money(v)}
                              </td>
                            );
                          })}
                          <td className="p-2 text-right tabular-nums">{money(report.totals.total?.result ?? 0)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Elige un rango de fechas válido.</p>
                )}
                <p className="text-xs text-muted-foreground">«Sin centro» muestra lo que se registró sin asignar, para que nada se pierda en el total.</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
