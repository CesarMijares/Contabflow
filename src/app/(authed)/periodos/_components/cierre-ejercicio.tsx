'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';

/** Cierre del ejercicio (prototipo 38 aprobado). */

type Preview = {
  year: number;
  date: string;
  incomes: number;
  expenses: number;
  netIncome: number;
  checks: {
    drafts: number;
    trialDifference: number;
    laborShare: number;
    incomeTax: number;
    decemberDepreciation: number;
    priorYearUnclosed: boolean;
    decemberClosed: boolean;
  };
  rows: Array<{ accountId: string; code: string; name: string; type: string; net: number }>;
  equityAccounts: Array<{ id: string; code: string; name: string }>;
  suggestedEquityId: string | null;
  activeClosing: { entryId: string; date: string } | null;
  history: Array<{ entryId: string; year: number; date: string; status: string; netIncome: number; createdAt: string | null }>;
};

const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fecha = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

function Check({ estado, titulo, detalle }: { estado: 'ok' | 'warn' | 'bad'; titulo: string; detalle: React.ReactNode }) {
  const color = estado === 'ok' ? 'bg-green-600' : estado === 'warn' ? 'bg-amber-500' : 'bg-red-600';
  return (
    <div className="flex gap-2.5 border-b border-slate-100 py-2.5 text-sm last:border-0">
      <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-extrabold text-white ${color}`}>
        {estado === 'ok' ? '✓' : estado === 'warn' ? '!' : '×'}
      </span>
      <div>
        <b>{titulo}</b>
        <div className="text-xs text-muted-foreground">{detalle}</div>
      </div>
    </div>
  );
}

export function CierreEjercicio() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const actual = new Date().getFullYear();
  const [year, setYear] = useState(new Date().getMonth() === 0 ? actual - 1 : actual);
  const [data, setData] = useState<Preview | null>(null);
  const [equityId, setEquityId] = useState('');
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [confirmar, setConfirmar] = useState<'cerrar' | 'revertir' | null>(null);

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    setCargando(true);
    try {
      const res = await fetch(`/api/periodos/cierre-ejercicio?companyId=${encodeURIComponent(companyId)}&year=${year}`, { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar.');
      setData(body);
      setEquityId(body.suggestedEquityId ?? '');
    } catch (error: any) {
      setData(null);
      toast({ variant: 'destructive', title: 'Cierre del ejercicio', description: error?.message });
    } finally {
      setCargando(false);
    }
  }, [user, companyId, year, headers, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const equity = data?.equityAccounts.find((a) => a.id === equityId);
  const lineas = useMemo(() => {
    if (!data) return [];
    const base = data.rows.map((r) => ({ ...r, debe: r.net < 0 ? -r.net : 0, haber: r.net > 0 ? r.net : 0 }));
    if (equity && Math.abs(data.netIncome) >= 0.01) {
      base.push({
        accountId: equity.id,
        code: equity.code,
        name: equity.name,
        type: 'EQUITY',
        net: 0,
        debe: data.netIncome < 0 ? -data.netIncome : 0,
        haber: data.netIncome > 0 ? data.netIncome : 0,
      });
    }
    return base;
  }, [data, equity]);
  const totalDebe = lineas.reduce((s, l) => s + l.debe, 0);
  const totalHaber = lineas.reduce((s, l) => s + l.haber, 0);

  const bloqueos = data
    ? [
        data.checks.drafts > 0 ? 'hay borradores' : null,
        Math.abs(data.checks.trialDifference) >= 0.01 ? 'el balance no cuadra' : null,
        data.checks.decemberClosed ? 'diciembre está cerrado' : null,
        !data.rows.length ? 'no hay ingresos ni gastos' : null,
        !equity ? 'falta la cuenta de patrimonio' : null,
      ].filter(Boolean)
    : [];
  const puedeCerrar = !!data && !data.activeClosing && bloqueos.length === 0;

  const ejecutar = async (accion: 'cerrar' | 'revertir') => {
    setGuardando(true);
    try {
      const res = await fetch('/api/periodos/cierre-ejercicio', {
        method: accion === 'cerrar' ? 'POST' : 'DELETE',
        headers: await headers(),
        body: JSON.stringify({ companyId, year, equityAccountId: equityId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo completar.');
      toast({ title: accion === 'cerrar' ? `Ejercicio ${year} cerrado` : `Cierre de ${year} revertido`, description: accion === 'cerrar' ? `Asiento ${body.entryId}.` : `Asiento ${body.reversalId}.` });
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
    } finally {
      setGuardando(false);
    }
  };

  const descargarExcel = async () => {
    if (!data) return;
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet(`Cierre ${year}`);
    sheet.addRow([`Asiento de cierre del ejercicio ${year} · ${fecha(data.date)}`]).font = { bold: true };
    sheet.addRow([]);
    sheet.addRow(['Código', 'Cuenta', 'Debe', 'Haber']).font = { bold: true };
    lineas.forEach((l) => sheet.addRow([l.code, l.name, l.debe || null, l.haber || null]));
    sheet.addRow(['', 'Totales', totalDebe, totalHaber]).font = { bold: true };
    sheet.getColumn(2).width = 42;
    [3, 4].forEach((c) => (sheet.getColumn(c).numFmt = '#,##0.00'));
    await downloadWorkbook(wb, `cierre-ejercicio-${year}.xlsx`);
  };

  const c = data?.checks;
  return (
    <>
      <Card>
        <CardContent className="space-y-5 p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Cierre del ejercicio</h2>
              <p className="text-sm text-muted-foreground">Lleva ingresos y gastos a cero y pasa el resultado al patrimonio</p>
            </div>
            <div className="flex gap-3">
              <div>
                <span className="mb-1 block text-xs text-muted-foreground">Ejercicio</span>
                <select
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  aria-label="Ejercicio"
                >
                  {[actual, actual - 1, actual - 2, actual - 3].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <span className="mb-1 block text-xs text-muted-foreground">Fecha del asiento</span>
                <div className="flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm">31/12/{year}</div>
              </div>
            </div>
          </div>

          {cargando && !data ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}

          {data && c ? (
            <>
              {data.activeClosing ? (
                <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
                  El ejercicio {year} ya está cerrado con el asiento <b>{data.activeClosing.entryId}</b>. Para cambiarlo, revierte el cierre
                  en la tabla de abajo.
                </div>
              ) : null}

              <div className="grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-semibold">Antes de cerrar</h3>
                  <Check
                    estado={c.drafts ? 'bad' : 'ok'}
                    titulo={c.drafts ? `${c.drafts} asiento(s) en borrador en ${year}` : `Sin asientos en borrador en ${year}`}
                    detalle={c.drafts ? 'Contabilízalos o elimínalos en Asientos.' : 'Todo lo del año está contabilizado.'}
                  />
                  <Check
                    estado={Math.abs(c.trialDifference) >= 0.01 ? 'bad' : 'ok'}
                    titulo={Math.abs(c.trialDifference) >= 0.01 ? 'El balance de comprobación no cuadra' : 'El balance de comprobación cuadra'}
                    detalle={Math.abs(c.trialDifference) >= 0.01 ? `Diferencia de $ ${money(c.trialDifference)}.` : 'Debe y haber suman lo mismo.'}
                  />
                  <Check
                    estado={c.laborShare && c.incomeTax ? 'ok' : 'warn'}
                    titulo="15% de participación de trabajadores e impuesto a la renta"
                    detalle={
                      c.laborShare || c.incomeTax
                        ? `Encontramos participación $ ${money(c.laborShare)} e impuesto a la renta $ ${money(c.incomeTax)}.`
                        : (
                            <>
                              No encontramos movimientos. Calcúlalos y regístralos en{' '}
                              <Link className="font-semibold underline" href="/conciliacion-tributaria">
                                Conciliación tributaria
                              </Link>{' '}
                              antes de cerrar.
                            </>
                          )
                    }
                  />
                  <Check
                    estado={c.decemberDepreciation ? 'ok' : 'warn'}
                    titulo={c.decemberDepreciation ? 'Depreciación de diciembre registrada' : 'Diciembre no tiene depreciación de activos fijos'}
                    detalle={c.decemberDepreciation ? `$ ${money(c.decemberDepreciation)}.` : 'Puedes cerrar igual, pero el resultado no la incluirá.'}
                  />
                  {c.priorYearUnclosed ? (
                    <Check estado="warn" titulo="Hay años anteriores sin cierre" detalle="Sus resultados seguirán en «resultados acumulados» hasta que los cierres." />
                  ) : null}
                  {c.decemberClosed ? (
                    <Check estado="bad" titulo={`Diciembre ${year} está cerrado`} detalle="Reábrelo arriba para registrar o revertir el cierre." />
                  ) : null}
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Resultado del ejercicio {year}</h3>
                  <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border p-3">
                      <div className="text-xs text-muted-foreground">Ingresos</div>
                      <div className="text-lg font-extrabold">$ {money(data.incomes)}</div>
                    </div>
                    <div className="rounded-xl border p-3">
                      <div className="text-xs text-muted-foreground">Gastos y costos</div>
                      <div className="text-lg font-extrabold">$ {money(data.expenses)}</div>
                    </div>
                    <div className={`rounded-xl border p-3 ${data.netIncome >= 0 ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'}`}>
                      <div className="text-xs text-muted-foreground">{data.netIncome >= 0 ? 'Utilidad neta' : 'Pérdida neta'}</div>
                      <div className={`text-lg font-extrabold ${data.netIncome >= 0 ? 'text-green-700' : 'text-red-700'}`}>$ {money(Math.abs(data.netIncome))}</div>
                    </div>
                  </div>
                  <span className="mb-1 mt-3 block text-xs text-muted-foreground">El resultado va a la cuenta</span>
                  <SearchableSelect
                    items={data.equityAccounts.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}`, keywords: `${a.code} ${a.name}` }))}
                    value={equityId}
                    onValueChange={setEquityId}
                    placeholder="Cuenta de patrimonio"
                    triggerClassName="w-full"
                  />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Si el año da pérdida, se propone la cuenta de pérdida del ejercicio. ¿No tienes la cuenta?{' '}
                    <Link href="/plan-de-cuentas" className="text-blue-600 hover:underline">
                      Créala en el Plan de Cuentas
                    </Link>
                    .
                  </p>
                </div>
              </div>

              {!data.activeClosing ? (
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">Vista previa del asiento de cierre</h3>
                      <p className="text-xs text-muted-foreground">
                        {fecha(data.date)} · «Cierre del ejercicio {year}» · no se guarda hasta que lo registres
                      </p>
                    </div>
                    {lineas.length ? (
                      <Badge className={Math.abs(totalDebe - totalHaber) < 0.01 ? 'bg-blue-100 text-blue-800 hover:bg-blue-100' : ''} variant={Math.abs(totalDebe - totalHaber) < 0.01 ? 'default' : 'destructive'}>
                        {Math.abs(totalDebe - totalHaber) < 0.01 ? 'Cuadra: debe = haber' : 'Elige la cuenta de patrimonio'}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                          <th className="p-2">Cuenta</th>
                          <th className="p-2">Nombre</th>
                          <th className="p-2 text-right">Saldo al 31/12</th>
                          <th className="p-2 text-right">Debe</th>
                          <th className="p-2 text-right">Haber</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lineas.map((l) => (
                          <tr key={l.accountId} className={`border-b ${l.type === 'EQUITY' ? 'bg-green-50 font-semibold' : ''}`}>
                            <td className="p-2 font-mono text-xs">{l.code}</td>
                            <td className="p-2">{l.name}</td>
                            <td className="p-2 text-right tabular-nums">{l.type === 'EQUITY' ? '' : `${money(Math.abs(l.net))} ${l.net > 0 ? 'Db' : 'Cr'}`}</td>
                            <td className="p-2 text-right tabular-nums">{l.debe ? money(l.debe) : ''}</td>
                            <td className="p-2 text-right tabular-nums">{l.haber ? money(l.haber) : ''}</td>
                          </tr>
                        ))}
                        {!lineas.length ? (
                          <tr>
                            <td colSpan={5} className="p-3 text-center text-muted-foreground">
                              No hay ingresos ni gastos en {year}.
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                      {lineas.length ? (
                        <tfoot>
                          <tr className="border-t-2 bg-muted/50 font-semibold">
                            <td className="p-2" colSpan={3}>
                              Totales
                            </td>
                            <td className="p-2 text-right tabular-nums">{money(totalDebe)}</td>
                            <td className="p-2 text-right tabular-nums">{money(totalHaber)}</td>
                          </tr>
                        </tfoot>
                      ) : null}
                    </table>
                  </div>
                  <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">
                      El Estado de Resultados de {year} sigue mostrando ingresos y gastos: el asiento de cierre no se descuenta de él.
                      {bloqueos.length ? <span className="block text-red-700">No se puede cerrar: {bloqueos.join(', ')}.</span> : null}
                    </p>
                    <div className="flex gap-2">
                      <Button variant="outline" onClick={descargarExcel} disabled={!lineas.length}>
                        Descargar Excel
                      </Button>
                      <Button onClick={() => setConfirmar('cerrar')} disabled={!puedeCerrar || guardando}>
                        Registrar asiento de cierre
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}

              {data.history.length ? (
                <div>
                  <h3 className="font-semibold">Ejercicios cerrados</h3>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                          <th className="p-2">Ejercicio</th>
                          <th className="p-2">Asiento</th>
                          <th className="p-2 text-right">Resultado</th>
                          <th className="p-2">Estado</th>
                          <th className="p-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {data.history.map((h) => (
                          <tr key={h.entryId} className="border-b">
                            <td className="p-2">{h.year}</td>
                            <td className="p-2 font-mono text-xs">{h.entryId}</td>
                            <td className={`p-2 text-right tabular-nums ${h.netIncome >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                              {h.netIncome >= 0 ? 'Utilidad' : 'Pérdida'} $ {money(Math.abs(h.netIncome))}
                            </td>
                            <td className="p-2">
                              {h.status === 'POSTED' ? <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Vigente</Badge> : <Badge variant="secondary">Revertido</Badge>}
                            </td>
                            <td className="p-2 text-right">
                              {h.status === 'POSTED' && h.year === year ? (
                                <Button variant="outline" size="sm" className="border-red-200 text-red-700" onClick={() => setConfirmar('revertir')} disabled={guardando}>
                                  Revertir cierre
                                </Button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Revertir crea el asiento contrario con la misma fecha; nada se borra.</p>
                </div>
              ) : null}
            </>
          ) : null}
        </CardContent>
      </Card>

      <AlertDialog open={!!confirmar} onOpenChange={(open) => !open && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmar === 'cerrar' ? `¿Cerrar el ejercicio ${year}?` : `¿Revertir el cierre de ${year}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar === 'cerrar'
                ? `Se registrará el asiento de cierre al 31/12/${year}: ingresos y gastos quedan en cero y ${
                    data && data.netIncome >= 0 ? 'la utilidad' : 'la pérdida'
                  } de $ ${money(Math.abs(data?.netIncome ?? 0))} pasa a ${equity?.code ?? ''} ${equity?.name ?? ''}. Después conviene cerrar los meses de ${year}.`
                : 'Se registrará el asiento contrario con la misma fecha. Ingresos y gastos vuelven a tener saldo y podrás cerrar de nuevo.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const accion = confirmar;
                setConfirmar(null);
                if (accion) void ejecutar(accion);
              }}
            >
              {confirmar === 'cerrar' ? 'Cerrar ejercicio' : 'Revertir cierre'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
