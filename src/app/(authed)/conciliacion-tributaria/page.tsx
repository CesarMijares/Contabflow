'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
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
import {
  buildProvisionLines,
  computeReconciliation,
  type BookFigures,
  type ProvisionAccounts,
  type ReconciliationInputs,
} from '@/lib/tax-reconciliation';

/** Conciliación tributaria (ítem 64, prototipo p64 aprobado). */

type AccountOption = { id: string; code: string; name: string; type: string };
type Payload = {
  year: number;
  date: string;
  profile: { ruc: string; taxpayer: 'sociedad' | 'natural'; rimpe: boolean; negocioPopular: boolean };
  books: BookFigures;
  inputs: ReconciliationInputs;
  accounts: ProvisionAccounts;
  assetBalances: Record<string, number>;
  accountOptions: AccountOption[];
  savedAt: string | null;
  activeProvision: { entryId: string; date: string } | null;
  yearClosed: boolean;
};

const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parse = (s: string) => {
  const n = Number(String(s).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};

/** Campo numérico que deja escribir libremente y entrega el número al salir. */
function Amount({ value, onChange, suffix, label }: { value: number; onChange: (n: number) => void; suffix?: string; label: string }) {
  const [text, setText] = useState(money(value));
  useEffect(() => setText(suffix ? String(value) : money(value)), [value, suffix]);
  return (
    <div className="inline-flex items-center gap-1">
      <Input
        aria-label={label}
        inputMode="decimal"
        className="h-8 w-32 text-right tabular-nums"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onChange(parse(text))}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {suffix ? <span className="text-sm text-muted-foreground">{suffix}</span> : null}
    </div>
  );
}

function Row({
  sign,
  label,
  hint,
  children,
  total,
  big,
}: {
  sign?: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  total?: boolean;
  big?: boolean;
}) {
  return (
    <tr className={`border-b border-slate-100 ${total ? 'bg-slate-50 font-bold' : ''} ${big ? 'text-base' : 'text-sm'}`}>
      <td className="w-7 py-2 text-center font-extrabold text-slate-500">{sign}</td>
      <td className="py-2 pr-2">
        {label}
        {hint ? <div className="text-xs font-normal text-muted-foreground">{hint}</div> : null}
      </td>
      <td className="py-2 text-right tabular-nums">{children}</td>
    </tr>
  );
}

const Auto = ({ children }: { children: React.ReactNode }) => (
  <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-px text-[10px] font-bold text-blue-800">{children}</span>
);

export default function ConciliacionTributariaPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const actual = new Date().getFullYear();
  const [year, setYear] = useState(new Date().getMonth() <= 3 ? actual - 1 : actual);
  const [data, setData] = useState<Payload | null>(null);
  const [inputs, setInputs] = useState<ReconciliationInputs | null>(null);
  const [accounts, setAccounts] = useState<ProvisionAccounts | null>(null);
  const [nuevo, setNuevo] = useState({ concept: '', amount: '' });
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [confirmar, setConfirmar] = useState<'registrar' | 'revertir' | null>(null);

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    setCargando(true);
    try {
      const res = await fetch(`/api/conciliacion-tributaria?companyId=${encodeURIComponent(companyId)}&year=${year}`, { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar.');
      setData(body);
      setInputs(body.inputs);
      setAccounts(body.accounts);
    } catch (error: any) {
      setData(null);
      toast({ variant: 'destructive', title: 'Conciliación tributaria', description: error?.message });
    } finally {
      setCargando(false);
    }
  }, [user, companyId, year, headers, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const set = <K extends keyof ReconciliationInputs>(key: K, value: ReconciliationInputs[K]) => setInputs((p) => (p ? { ...p, [key]: value } : p));

  const books = useMemo<BookFigures | null>(() => {
    if (!data || !accounts) return null;
    return {
      ...data.books,
      withholdingsBalance: accounts.withholdings ? data.assetBalances[accounts.withholdings] ?? 0 : 0,
      advancesBalance: accounts.advances ? data.assetBalances[accounts.advances] ?? 0 : 0,
    };
  }, [data, accounts]);

  const rec = useMemo(() => (data && books && inputs ? computeReconciliation(year, books, inputs) : null), [data, books, inputs, year]);
  const fullAccounts = useMemo(() => (data?.accountOptions ?? []).map((a) => ({ ...a, acceptsEntries: true, isActive: true })), [data]);
  const asiento = useMemo(() => (rec && accounts ? buildProvisionLines(rec, fullAccounts, accounts) : null), [rec, accounts, fullAccounts]);
  const lineas = asiento && 'lines' in asiento ? asiento.lines : [];
  const totalDebe = lineas.reduce((s, l) => s + l.debe, 0);
  const totalHaber = lineas.reduce((s, l) => s + l.haber, 0);

  const opciones = (type: string) =>
    (data?.accountOptions ?? [])
      .filter((a) => a.type === type)
      .map((a) => ({ value: a.id, label: `${a.code} ${a.name}`, keywords: `${a.code} ${a.name}` }));

  const enviar = async (method: 'PUT' | 'POST' | 'DELETE') => {
    setGuardando(true);
    try {
      const res = await fetch('/api/conciliacion-tributaria', {
        method,
        headers: await headers(),
        body: JSON.stringify({ companyId, year, inputs, accounts }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo completar.');
      toast({
        title: method === 'PUT' ? 'Borrador guardado' : method === 'POST' ? `Provisión ${year} registrada` : `Provisión ${year} revertida`,
        description: method === 'POST' ? `Asiento ${body.entryId}.` : method === 'DELETE' ? `Asiento ${body.reversalId}.` : undefined,
      });
      if (method !== 'PUT') await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
    } finally {
      setGuardando(false);
    }
  };

  const descargarExcel = async () => {
    if (!rec) return;
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet(`Conciliación ${year}`);
    s.addRow([`Conciliación tributaria ${year} · ${rec.taxpayer === 'sociedad' ? 'Sociedad' : 'Persona natural'}`]).font = { bold: true };
    s.addRow(['Revísala con tu contador antes de declarar.']);
    s.addRow([]);
    const filas: Array<[string, number, boolean?]> = [
      ['Ingresos del ejercicio', rec.incomes],
      ['(−) Costos y gastos', rec.expenses],
      ['(=) Utilidad contable', rec.accountingProfit, true],
      ['(−) 15% participación de trabajadores', rec.laborShare],
      ...inputs!.nonDeductibles.map((n) => [`(+) No deducible: ${n.concept}`, n.amount] as [string, number]),
      ['(−) Ingresos exentos', rec.exemptIncome],
      ['(+) Gastos para generar ingresos exentos', rec.exemptExpenses],
      ['(+) Participación atribuible a ingresos exentos', rec.laborShareOnExempt],
      ['(−) Amortización de pérdidas tributarias', rec.lossCarryforward],
      ['(−) Deducciones adicionales', rec.additionalDeductions],
      ['(=) Base imponible', rec.taxableIncome, true],
      ['(=) Impuesto causado', rec.taxBeforeRebate, true],
      ...(rec.taxpayer === 'natural' ? [['(−) Rebaja por gastos personales', rec.personalRebate] as [string, number]] : []),
      ['(−) Retenciones del año', rec.withholdings],
      ['(−) Anticipo y crédito de años anteriores', rec.advances],
      [rec.payable >= 0 ? '(=) Impuesto a la renta a pagar' : '(=) Saldo a favor', Math.abs(rec.payable), true],
    ];
    filas.forEach(([label, value, bold]) => {
      const r = s.addRow([label, value]);
      if (bold) r.font = { bold: true };
    });
    s.addRow([]);
    s.addRow([`Asiento de provisión al 31/12/${year}`]).font = { bold: true };
    s.addRow(['Código', 'Cuenta', 'Debe', 'Haber']).font = { bold: true };
    lineas.forEach((l) => s.addRow([l.accountCode, l.accountName, l.debe || null, l.haber || null]));
    s.getColumn(1).width = 46;
    s.getColumn(2).width = 40;
    [2, 3, 4].forEach((c) => (s.getColumn(c).numFmt = '#,##0.00'));
    await downloadWorkbook(wb, `conciliacion-tributaria-${year}.xlsx`);
  };

  const registrada = data?.activeProvision;
  const bloqueado = !!registrada || !!data?.yearClosed;
  const error = asiento && 'error' in asiento ? asiento.error : null;

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Conciliación tributaria</h1>
            <p className="text-sm text-muted-foreground">De la utilidad contable al impuesto a la renta a pagar · base para el Formulario 101</p>
          </div>
        </div>
      </header>

      <main className="flex-1 space-y-4 overflow-auto p-4 sm:p-6">
        <Card>
          <CardContent className="space-y-5 p-4 sm:p-6">
            <div className="flex flex-wrap gap-3">
              <label className="text-xs text-muted-foreground">
                <span className="mb-1 block">Ejercicio</span>
                <select className="h-9 rounded-md border bg-background px-3 text-sm text-foreground" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                  {[actual, actual - 1, actual - 2, actual - 3].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              {inputs ? (
                <>
                  <label className="text-xs text-muted-foreground">
                    <span className="mb-1 block">Contribuyente</span>
                    <select
                      className="h-9 rounded-md border bg-background px-3 text-sm text-foreground"
                      value={inputs.taxpayer}
                      disabled={bloqueado}
                      onChange={(e) => set('taxpayer', e.target.value as 'sociedad' | 'natural')}
                    >
                      <option value="sociedad">Sociedad · tarifa {inputs.companyRate}%</option>
                      <option value="natural">Persona natural obligada a llevar contabilidad</option>
                    </select>
                  </label>
                  <label className="text-xs text-muted-foreground">
                    <span className="mb-1 block">Trabajadores en relación de dependencia</span>
                    <select
                      className="h-9 rounded-md border bg-background px-3 text-sm text-foreground"
                      value={inputs.hasWorkers ? 'si' : 'no'}
                      disabled={bloqueado}
                      onChange={(e) => set('hasWorkers', e.target.value === 'si')}
                    >
                      <option value="si">Sí (15% de participación)</option>
                      <option value="no">No</option>
                    </select>
                  </label>
                </>
              ) : null}
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <b>Revísala con tu contador antes de declarar.</b> Los gastos no deducibles y los ingresos exentos dependen de cada caso: ContabFlow
              los suma, pero no decide cuáles son. RIMPE no usa esta conciliación (su impuesto se calcula sobre ingresos).
            </div>
            {data?.profile.rimpe ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                Tu perfil tributario está en <b>RIMPE{data.profile.negocioPopular ? ' Negocio popular' : ''}</b>. Si sigues en ese régimen, tu impuesto sale de
                la tabla sobre ingresos brutos y esta conciliación no aplica.
              </div>
            ) : null}
            {registrada ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
                <span>
                  Provisión registrada en el asiento <b>{registrada.entryId}</b>. Para cambiar valores, revírtela y vuelve a registrarla.
                </span>
                {!data?.yearClosed ? (
                  <Button size="sm" variant="outline" disabled={guardando} onClick={() => setConfirmar('revertir')}>
                    Revertir provisión
                  </Button>
                ) : null}
              </div>
            ) : null}
            {data?.yearClosed ? (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                El ejercicio {year} está cerrado. Para registrar o revertir la provisión, revierte primero el cierre en{' '}
                <Link className="font-semibold underline" href="/periodos">
                  Periodos
                </Link>
                .
              </div>
            ) : null}

            {cargando && !data ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}

            {data && inputs && rec && accounts ? (
              <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
                <div>
                  <table className="w-full">
                    <tbody>
                      <Row label={<>Ingresos del ejercicio <Auto>de tus libros</Auto></>}>{money(rec.incomes)}</Row>
                      <Row sign="−" label={<>Costos y gastos (sin participación ni impuesto) <Auto>de tus libros</Auto></>}>
                        {money(rec.expenses)}
                      </Row>
                      <Row sign="=" total label="Utilidad contable">
                        {money(rec.accountingProfit)}
                      </Row>
                      <Row sign="−" label="15% participación de trabajadores" hint={!inputs.hasWorkers ? 'Sin trabajadores en relación de dependencia' : undefined}>
                        {money(rec.laborShare)}
                      </Row>
                      <Row
                        sign="+"
                        label="Gastos no deducibles"
                        hint={
                          <div className="mt-1 space-y-1">
                            {inputs.nonDeductibles.map((n, i) => (
                              <div key={i} className="flex items-center gap-2">
                                <span>
                                  {n.concept} {money(n.amount)}
                                </span>
                                {!bloqueado ? (
                                  <button
                                    type="button"
                                    aria-label={`Quitar ${n.concept}`}
                                    className="text-slate-400 hover:text-red-600"
                                    onClick={() => set('nonDeductibles', inputs.nonDeductibles.filter((_, j) => j !== i))}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                ) : null}
                              </div>
                            ))}
                            {!bloqueado ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Input
                                  className="h-7 w-44 text-xs"
                                  placeholder="Concepto (multas, sin factura…)"
                                  value={nuevo.concept}
                                  onChange={(e) => setNuevo((p) => ({ ...p, concept: e.target.value }))}
                                />
                                <Input
                                  className="h-7 w-24 text-right text-xs"
                                  inputMode="decimal"
                                  placeholder="0,00"
                                  value={nuevo.amount}
                                  onChange={(e) => setNuevo((p) => ({ ...p, amount: e.target.value }))}
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs text-blue-700"
                                  disabled={!nuevo.concept.trim() || parse(nuevo.amount) <= 0}
                                  onClick={() => {
                                    set('nonDeductibles', [...inputs.nonDeductibles, { concept: nuevo.concept.trim(), amount: parse(nuevo.amount) }]);
                                    setNuevo({ concept: '', amount: '' });
                                  }}
                                >
                                  <Plus className="mr-1 h-3.5 w-3.5" /> agregar
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        }
                      >
                        {money(rec.nonDeductibles)}
                      </Row>
                      <Row sign="−" label="Ingresos exentos">
                        <Amount label="Ingresos exentos" value={inputs.exemptIncome} onChange={(n) => set('exemptIncome', n)} />
                      </Row>
                      <Row sign="+" label="Gastos para generar ingresos exentos">
                        <Amount label="Gastos para generar ingresos exentos" value={inputs.exemptExpenses} onChange={(n) => set('exemptExpenses', n)} />
                      </Row>
                      <Row sign="+" label={<>Participación atribuible a ingresos exentos <Auto>automático</Auto></>}>
                        {money(rec.laborShareOnExempt)}
                      </Row>
                      <Row
                        sign="−"
                        label="Amortización de pérdidas tributarias"
                        hint={`Máximo 25% de la utilidad gravable: $ ${money(rec.lossCarryforwardCap)}`}
                      >
                        <Amount label="Amortización de pérdidas" value={inputs.lossCarryforward} onChange={(n) => set('lossCarryforward', n)} />
                      </Row>
                      <Row sign="−" label="Deducciones adicionales">
                        <Amount label="Deducciones adicionales" value={inputs.additionalDeductions} onChange={(n) => set('additionalDeductions', n)} />
                      </Row>
                      <Row sign="=" total label={rec.taxableIncome < 0 ? 'Pérdida tributaria' : 'Base imponible'}>
                        {money(rec.taxableIncome)}
                      </Row>
                      {rec.taxpayer === 'sociedad' ? (
                        <Row sign="×" label="Tarifa sociedades" hint="25% general; ajústala si tu caso tiene recargo o reducción">
                          <Amount label="Tarifa" suffix="%" value={inputs.companyRate} onChange={(n) => set('companyRate', Math.min(50, n))} />
                        </Row>
                      ) : (
                        <Row
                          sign="×"
                          label={`Tabla personas naturales ${rec.tableYear}`}
                          hint={
                            rec.bracket
                              ? `Fracción básica ${money(rec.bracket.from)} · impuesto ${money(rec.bracket.base)} + ${rec.bracket.rate}% del excedente`
                              : undefined
                          }
                        >
                          {rec.bracket?.rate ?? 0} %
                        </Row>
                      )}
                      <Row sign="=" total label="Impuesto a la renta causado">
                        {money(rec.taxBeforeRebate)}
                      </Row>
                      {rec.taxpayer === 'natural' ? (
                        <Row sign="−" label="Rebaja por gastos personales" hint="Según tu proyección de gastos personales">
                          <Amount label="Rebaja por gastos personales" value={inputs.personalRebate} onChange={(n) => set('personalRebate', n)} />
                        </Row>
                      ) : null}
                      <Row
                        sign="−"
                        label="Retenciones que te hicieron en el año"
                        hint={
                          <>
                            Saldo en libros: {money(books?.withholdingsBalance ?? 0)}
                            {inputs.withholdings !== null ? (
                              <button type="button" className="ml-2 text-blue-700 underline" onClick={() => set('withholdings', null)}>
                                usar saldo
                              </button>
                            ) : null}
                          </>
                        }
                      >
                        <Amount label="Retenciones" value={rec.withholdings} onChange={(n) => set('withholdings', n)} />
                      </Row>
                      <Row
                        sign="−"
                        label="Anticipo pagado y crédito de años anteriores"
                        hint={
                          <>
                            Saldo en libros: {money(books?.advancesBalance ?? 0)}
                            {inputs.advances !== null ? (
                              <button type="button" className="ml-2 text-blue-700 underline" onClick={() => set('advances', null)}>
                                usar saldo
                              </button>
                            ) : null}
                          </>
                        }
                      >
                        <Amount label="Anticipo y crédito" value={rec.advances} onChange={(n) => set('advances', n)} />
                      </Row>
                      <Row sign="=" total big label={rec.payable >= 0 ? 'Impuesto a la renta a pagar' : 'Saldo a favor'}>
                        <span className={rec.payable > 0 ? 'text-red-700' : 'text-green-700'}>{money(Math.abs(rec.payable))}</span>
                      </Row>
                    </tbody>
                  </table>
                  {rec.warnings.length ? (
                    <ul className="mt-3 space-y-1 text-xs text-amber-800">
                      {rec.warnings.map((w) => (
                        <li key={w}>• {w}</li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="mt-2 text-xs text-muted-foreground">
                    Retenciones y anticipo se compensan hasta el impuesto causado; lo que sobra queda como crédito tributario.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      ['15% trabajadores', rec.laborShare, ''],
                      ['IR causado', rec.incomeTax, ''],
                      ['Tasa efectiva', null, `${rec.effectiveRate.toLocaleString('es-EC')} %`],
                      [rec.payable >= 0 ? 'IR a pagar' : 'Saldo a favor', Math.abs(rec.payable), rec.payable > 0 ? 'bad' : 'good'],
                    ].map(([label, value, extra]) => (
                      <div
                        key={String(label)}
                        className={`rounded-xl border p-3 ${extra === 'bad' ? 'border-red-200 bg-red-50' : extra === 'good' ? 'border-green-200 bg-green-50' : ''}`}
                      >
                        <div className="text-xs text-muted-foreground">{label}</div>
                        <div className={`text-xl font-extrabold tabular-nums ${extra === 'bad' ? 'text-red-700' : extra === 'good' ? 'text-green-700' : ''}`}>
                          {value === null ? extra : `$ ${money(Number(value))}`}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold">Asiento de provisión al 31/12/{year}</h3>
                    <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                      {(
                        [
                          ['laborExpense', 'Gasto participación', 'EXPENSE'],
                          ['laborPayable', 'Participación por pagar', 'LIABILITY'],
                          ['taxExpense', 'Gasto impuesto a la renta', 'EXPENSE'],
                          ['taxPayable', 'IR por pagar', 'LIABILITY'],
                          ['withholdings', 'Retenciones IR por cobrar', 'ASSET'],
                          ['advances', 'Anticipo IR', 'ASSET'],
                        ] as Array<[keyof ProvisionAccounts, string, string]>
                      ).map(([key, label, type]) => (
                        <label key={key} className="text-muted-foreground">
                          <span className="mb-0.5 block">{label}</span>
                          <SearchableSelect
                            items={opciones(type)}
                            value={accounts[key]}
                            onValueChange={(v) => setAccounts((p) => (p ? { ...p, [key]: v } : p))}
                            placeholder="Elegir cuenta"
                            searchPlaceholder="Código o nombre"
                            emptyMessage="Sin cuentas de ese tipo"
                            disabled={bloqueado}
                            triggerClassName="h-8 text-xs"
                          />
                        </label>
                      ))}
                    </div>
                    {error ? (
                      <p className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">{error}</p>
                    ) : (
                      <table className="mt-3 w-full text-sm">
                        <thead>
                          <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                            <th className="py-1.5">Cuenta</th>
                            <th className="py-1.5 text-right">Debe</th>
                            <th className="py-1.5 text-right">Haber</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lineas.map((l, i) => (
                            <tr key={i} className="border-b border-slate-100">
                              <td className="py-1.5">
                                <span className="font-mono text-xs text-slate-500">{l.accountCode}</span> {l.accountName}
                              </td>
                              <td className="py-1.5 text-right tabular-nums">{l.debe ? money(l.debe) : ''}</td>
                              <td className="py-1.5 text-right tabular-nums">{l.haber ? money(l.haber) : ''}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="font-bold">
                            <td className="py-1.5">Totales</td>
                            <td className="py-1.5 text-right tabular-nums">{money(totalDebe)}</td>
                            <td className="py-1.5 text-right tabular-nums">{money(totalHaber)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">
                      Las cuentas se sugieren por nombre; puedes cambiarlas. Se registra una sola vez por año y se revierte con la misma fecha.
                    </p>
                  </div>

                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="outline" disabled={guardando || bloqueado} onClick={() => enviar('PUT')}>
                      Guardar borrador
                    </Button>
                    <Button variant="outline" onClick={descargarExcel}>
                      Excel
                    </Button>
                    <Button disabled={guardando || bloqueado || !!error} onClick={() => setConfirmar('registrar')}>
                      Registrar provisión
                    </Button>
                  </div>
                  {data.savedAt ? <p className="text-right text-xs text-muted-foreground">Borrador guardado el {new Date(data.savedAt).toLocaleString('es-EC')}</p> : null}

                  <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                    Después: <b>Cierre del ejercicio</b> en{' '}
                    <Link className="underline" href="/periodos">
                      Periodos
                    </Link>{' '}
                    detectará la participación y el impuesto y podrás cerrar {year}.
                  </div>
                  {data.books.recordedLaborShare || data.books.recordedIncomeTax ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="outline">En libros</Badge>
                      Participación $ {money(data.books.recordedLaborShare)} · impuesto a la renta $ {money(data.books.recordedIncomeTax)}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </main>

      <AlertDialog open={confirmar !== null} onOpenChange={(o) => !o && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmar === 'registrar' ? `¿Registrar la provisión de ${year}?` : `¿Revertir la provisión de ${year}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar === 'registrar' && rec
                ? `Se contabiliza al 31/12/${year}: participación $ ${money(rec.laborShare)} e impuesto a la renta $ ${money(rec.incomeTax)}. Confirma los ajustes con tu contador.`
                : 'Se registra un asiento contrario con la misma fecha; el original queda como revertido. Nada se borra.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const accion = confirmar;
                setConfirmar(null);
                void enviar(accion === 'registrar' ? 'POST' : 'DELETE');
              }}
            >
              {confirmar === 'registrar' ? 'Registrar' : 'Revertir'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
