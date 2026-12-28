'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { postJournalEntry } from '@/services/accounting-service';
import {
  autoMatch,
  conceptRuleKey,
  detectBankProfile,
  detectColumns,
  mappingProblem,
  parseStatement,
  statementClosingBalance,
  suggestCounterAccount,
  summarize,
  type BankMovement,
  type BookMovement,
  type ColumnKey,
  type ColumnMapping,
  type Pair,
} from '@/lib/bank-reconciliation';

/** Conciliación bancaria con el estado de cuenta importado (prototipo 39 aprobado). */

type Account = { id: string; code: string; name: string; type?: string; likelyBank?: boolean };
type Books = {
  month: string;
  monthEnd: string;
  bookBalance: number;
  bookMovements: BookMovement[];
  closed: { bankBalance: number; bookBalance: number; inTransit: number; fileName: string; matched: number; closedAt: string | null } | null;
  history: Array<{ month: string; bankBalance: number; inTransit: number; matched: number }>;
};

const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const nombreMes = (ym: string) => new Intl.DateTimeFormat('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-15T12:00:00Z`));
const COLUMNAS: Array<[ColumnKey, string]> = [
  ['fecha', 'Fecha'],
  ['concepto', 'Concepto'],
  ['documento', 'Documento'],
  ['debito', 'Débito'],
  ['credito', 'Crédito'],
  ['monto', 'Monto (con signo)'],
  ['saldo', 'Saldo'],
  ['tipo', 'Tipo D/C'],
];

export default function ConciliacionPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const mesActual = hoyEcuador().slice(0, 7);

  const [bankAccounts, setBankAccounts] = useState<Account[]>([]);
  const [counterAccounts, setCounterAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState('');
  const [month, setMonth] = useState(() => {
    const [y, m] = mesActual.split('-').map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  });
  const [books, setBooks] = useState<Books | null>(null);

  const [fileName, setFileName] = useState('');
  const [bancoDetectado, setBancoDetectado] = useState<string | null>(null);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [showMapping, setShowMapping] = useState(false);
  const [bankBalanceText, setBankBalanceText] = useState('');

  const [manual, setManual] = useState<Pair[]>([]);
  const [separated, setSeparated] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [crear, setCrear] = useState<{ movement: BankMovement; counterId: string; description: string } | null>(null);
  const [confirm, setConfirm] = useState<'cerrar' | 'reabrir' | null>(null);

  const authHeaders = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    const q = accountId ? `&accountId=${encodeURIComponent(accountId)}&month=${month}` : '';
    const res = await fetch(`/api/conciliacion?companyId=${encodeURIComponent(companyId)}${q}`, { headers: await authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast({ variant: 'destructive', title: 'Conciliación bancaria', description: data.error });
      return;
    }
    const cuentas: Account[] = data.bankAccounts ?? [];
    setBankAccounts([...cuentas].sort((a, b) => Number(!!b.likelyBank) - Number(!!a.likelyBank) || a.code.localeCompare(b.code)));
    setCounterAccounts(data.counterAccounts ?? []);
    if (!accountId) {
      const sugerida = cuentas.find((a) => a.likelyBank);
      if (sugerida) setAccountId(sugerida.id);
    }
    setBooks(accountId ? data : null);
  }, [user, companyId, accountId, month, authHeaders, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    setManual([]);
    setSeparated([]);
  }, [accountId, month]);

  const parsed = useMemo(() => (rawRows.length && !mappingProblem(mapping) ? parseStatement(rawRows, mapping) : { movements: [], errors: [] }), [rawRows, mapping]);
  const bank = useMemo(() => parsed.movements.filter((m) => m.date.slice(0, 7) === month), [parsed, month]);
  const fueraDelMes = parsed.movements.length - bank.length;
  const book = useMemo(() => books?.bookMovements ?? [], [books]);

  const { pairs, suggestions } = useMemo(() => {
    const usedRows = new Set(manual.map((p) => p.bankRow));
    const usedLines = new Set(manual.flatMap((p) => p.lineIds));
    const bankLeft = bank.filter((m) => !usedRows.has(m.row) && !separated.includes(m.row));
    const bookLeft = book.filter((l) => !usedLines.has(l.lineId));
    const auto = autoMatch(bankLeft, bookLeft);
    return { pairs: [...manual, ...auto.pairs], suggestions: auto.suggestions };
  }, [bank, book, manual, separated]);

  const bankBalance = Number(bankBalanceText.replace(',', '.'));
  const resumen = useMemo(
    () => (books && Number.isFinite(bankBalance) && bankBalanceText !== '' ? summarize({ bank, book, pairs, bankBalance, bookBalance: books.bookBalance }) : null),
    [bank, book, pairs, bankBalance, bankBalanceText, books]
  );
  const puedeCerrar = !!resumen && bank.length > 0 && resumen.bankOnly.length === 0 && Math.abs(resumen.unexplained) < 0.01;

  const importar = async (file: File) => {
    try {
      const { readSheetObjects } = await import('@/lib/excel');
      const rows = await readSheetObjects(await file.arrayBuffer(), { fileName: file.name });
      const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
      const detected = detectColumns(cols);
      setFileName(file.name);
      setBancoDetectado(detectBankProfile(cols, file.name));
      setRawRows(rows);
      setHeaders(cols);
      setMapping(detected);
      setShowMapping(!!mappingProblem(detected));
      setManual([]);
      setSeparated([]);
      const movs = parseStatement(rows, detected).movements.filter((m) => m.date.slice(0, 7) === month);
      const saldo = statementClosingBalance(movs);
      setBankBalanceText(saldo === null ? '' : String(saldo));
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se pudo leer el archivo', description: error?.message });
    }
  };

  const abrirCrear = (movement: BankMovement) => {
    let aprendida = '';
    try {
      const reglas = JSON.parse(localStorage.getItem(`conciliacion-reglas-${companyId}`) || '{}');
      aprendida = reglas[conceptRuleKey(movement.concept)] || '';
    } catch { /* sin reglas */ }
    setCrear({ movement, counterId: aprendida || suggestCounterAccount(movement.concept, movement.amount, counterAccounts), description: movement.concept || 'Movimiento bancario' });
  };

  const registrarAsiento = async () => {
    if (!crear || !accountId) return;
    const banco = bankAccounts.find((a) => a.id === accountId)!;
    const otra = counterAccounts.find((a) => a.id === crear.counterId);
    if (!otra) {
      toast({ variant: 'destructive', title: 'Elige la cuenta de contrapartida' });
      return;
    }
    const monto = Math.abs(crear.movement.amount);
    const entra = crear.movement.amount > 0;
    setBusy(true);
    try {
      await postJournalEntry({
        companyId,
        date: crear.movement.date,
        description: crear.description,
        reference: { module: 'conciliacion', operationId: `${accountId}-${month}-fila-${crear.movement.row}` },
        lines: [
          { accountId: banco.id, accountCode: banco.code, accountName: banco.name, debe: entra ? monto : 0, haber: entra ? 0 : monto },
          { accountId: otra.id, accountCode: otra.code, accountName: otra.name, debe: entra ? 0 : monto, haber: entra ? monto : 0 },
        ],
      });
      try {
        const key = `conciliacion-reglas-${companyId}`;
        const reglas = JSON.parse(localStorage.getItem(key) || '{}');
        reglas[conceptRuleKey(crear.movement.concept)] = otra.id;
        localStorage.setItem(key, JSON.stringify(reglas));
      } catch { /* regla no guardada */ }
      toast({ title: 'Asiento registrado', description: 'Se emparejó con el movimiento del banco y la contrapartida quedó aprendida.' });
      setCrear(null);
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se registró', description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const ejecutar = async () => {
    const accion = confirm;
    setConfirm(null);
    setBusy(true);
    try {
      const res = await fetch('/api/conciliacion', {
        method: accion === 'cerrar' ? 'POST' : 'DELETE',
        headers: await authHeaders(),
        body: JSON.stringify({ companyId, accountId, month, fileName, bankBalance, movements: bank, pairs }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast({ title: accion === 'cerrar' ? `Conciliación de ${nombreMes(month)} cerrada` : 'Conciliación reabierta' });
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const meses = useMemo(() => {
    const lista: string[] = [];
    let [y, m] = mesActual.split('-').map(Number);
    for (let i = 0; i < 18; i += 1) {
      lista.push(`${y}-${String(m).padStart(2, '0')}`);
      m -= 1;
      if (!m) {
        m = 12;
        y -= 1;
      }
    }
    return lista;
  }, [mesActual]);

  const bankByRow = new Map(bank.map((m) => [m.row, m]));
  const bookById = new Map(book.map((l) => [l.lineId, l]));
  const colorMonto = (n: number) => (n < 0 ? 'text-red-700' : '');

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex min-h-16 shrink-0 items-center gap-4 border-b bg-card px-4 py-2 sm:px-6">
        <SidebarTrigger className="md:hidden" />
        <div>
          <h1 className="font-headline text-xl font-semibold sm:text-2xl">Conciliación bancaria</h1>
          <p className="text-sm text-muted-foreground">Compara el estado de cuenta del banco con tus asientos y cuadra la diferencia</p>
        </div>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6">
        <div className="mx-auto max-w-7xl space-y-5">
          <Card>
            <CardContent className="space-y-4 p-4 sm:p-6">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[240px] flex-1">
                  <span className="mb-1 block text-xs text-muted-foreground">Cuenta bancaria</span>
                  <SearchableSelect
                    items={bankAccounts.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}`, keywords: `${a.code} ${a.name}` }))}
                    value={accountId}
                    onValueChange={setAccountId}
                    placeholder="Elige la cuenta del banco"
                    triggerClassName="w-full"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-xs text-muted-foreground">Mes</span>
                  <select className="h-10 rounded-md border bg-background px-2 text-sm capitalize" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Mes">
                    {meses.map((m) => (
                      <option key={m} value={m}>
                        {nombreMes(m)}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void importar(f);
                    e.target.value = '';
                  }}
                />
                <Button onClick={() => fileRef.current?.click()} disabled={!accountId || !!books?.closed}>
                  <Upload className="mr-2 h-4 w-4" />
                  Importar estado de cuenta
                </Button>
              </div>

              {books?.closed ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
                  <span>
                    La conciliación de <b>{nombreMes(month)}</b> está cerrada: {books.closed.matched} movimientos conciliados, saldo del banco $ {money(books.closed.bankBalance)}, en tránsito $ {money(books.closed.inTransit)}
                    {books.closed.fileName ? ` (${books.closed.fileName})` : ''}.
                  </span>
                  <Button variant="outline" size="sm" className="border-red-200 text-red-700" onClick={() => setConfirm('reabrir')} disabled={busy}>
                    Reabrir
                  </Button>
                </div>
              ) : null}

              {fileName && !books?.closed ? (
                <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                  <div>
                    Archivo <b>{fileName}</b>{bancoDetectado ? <> · formato <b>{bancoDetectado}</b> reconocido</> : null} · {bank.length} movimientos de {nombreMes(month)}
                    {fueraDelMes ? ` (se ignoran ${fueraDelMes} de otros meses)` : ''} · columnas:{' '}
                    {COLUMNAS.filter(([k]) => mapping[k]).map(([k, l]) => `${l} = «${mapping[k]}»`).join(', ') || 'ninguna'}.{' '}
                    <button type="button" className="font-semibold underline" onClick={() => setShowMapping((v) => !v)}>
                      Cambiar columnas
                    </button>
                  </div>
                  {mappingProblem(mapping) ? <div className="font-semibold text-red-700">{mappingProblem(mapping)}</div> : null}
                  {parsed.errors.length ? (
                    <div className="text-amber-800">
                      {parsed.errors.slice(0, 3).join(' ')}
                      {parsed.errors.length > 3 ? ` … y ${parsed.errors.length - 3} más.` : ''}
                    </div>
                  ) : null}
                  {showMapping ? (
                    <div className="grid gap-2 sm:grid-cols-4">
                      {COLUMNAS.map(([key, label]) => (
                        <label key={key} className="text-xs">
                          {label}
                          <select
                            className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground"
                            value={mapping[key] ?? ''}
                            onChange={(e) => setMapping({ ...mapping, [key]: e.target.value || undefined })}
                          >
                            <option value="">—</option>
                            {headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  ) : null}
                  <label className="flex flex-wrap items-center gap-2 text-xs">
                    Saldo final del banco al {books ? books.monthEnd.split('-').reverse().join('/') : ''}
                    <Input className="h-8 w-40 bg-background" inputMode="decimal" value={bankBalanceText} onChange={(e) => setBankBalanceText(e.target.value)} placeholder="Ej. 18640.22" />
                    {bankBalanceText === '' ? <span className="text-amber-800">El archivo no trae saldo: escríbelo del estado de cuenta.</span> : null}
                  </label>
                </div>
              ) : null}

              {books && !books.closed ? (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-xl border p-3">
                    <div className="text-xs text-muted-foreground">Saldo según banco</div>
                    <div className="text-lg font-extrabold sm:text-2xl">{resumen ? `$ ${money(bankBalance)}` : '—'}</div>
                  </div>
                  <div className="rounded-xl border p-3">
                    <div className="text-xs text-muted-foreground">Saldo según libros</div>
                    <div className="text-lg font-extrabold sm:text-2xl">$ {money(books.bookBalance)}</div>
                  </div>
                  <div className="rounded-xl border p-3">
                    <div className="text-xs text-muted-foreground">En tránsito (solo en libros)</div>
                    <div className="text-lg font-extrabold sm:text-2xl">{resumen ? `$ ${money(resumen.inTransit)}` : '—'}</div>
                  </div>
                  <div className={`rounded-xl border p-3 ${resumen && Math.abs(resumen.unexplained) >= 0.01 ? 'border-amber-200 bg-amber-50' : resumen ? 'border-green-200 bg-green-50' : ''}`}>
                    <div className="text-xs text-muted-foreground">Diferencia sin explicar</div>
                    <div className={`text-lg font-extrabold sm:text-2xl ${resumen && Math.abs(resumen.unexplained) >= 0.01 ? 'text-amber-700' : 'text-green-700'}`}>
                      {resumen ? `$ ${money(resumen.unexplained)}` : '—'}
                    </div>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {books && !books.closed && fileName && resumen ? (
            <>
              <div className="grid gap-5 lg:grid-cols-2">
                <Card>
                  <CardContent className="space-y-3 p-4 sm:p-6">
                    <div className="flex items-start justify-between">
                      <div>
                        <h2 className="text-lg font-semibold">Solo en el banco</h2>
                        <p className="text-sm text-muted-foreground">Movimientos que no tienen asiento</p>
                      </div>
                      <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">{resumen.bankOnly.length}</Badge>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[460px] text-sm">
                        <tbody>
                          {resumen.bankOnly.map((m) => {
                            const iguales = resumen.bookOnly.filter((l) => Math.round(l.amount * 100) === Math.round(m.amount * 100));
                            return (
                              <tr key={m.row} className="border-b">
                                <td className="p-2">{dm(m.date)}</td>
                                <td className="p-2">
                                  {m.concept || '—'}
                                  {m.document ? <div className="text-xs text-muted-foreground">Doc. {m.document}</div> : null}
                                </td>
                                <td className={`p-2 text-right tabular-nums ${colorMonto(m.amount)}`}>{money(m.amount)}</td>
                                <td className="whitespace-nowrap p-2 text-right">
                                  {iguales.length ? (
                                    <select
                                      className="mr-2 h-8 max-w-[150px] rounded-md border bg-background px-1 text-xs"
                                      value=""
                                      onChange={(e) => e.target.value && setManual([...manual, { bankRow: m.row, lineIds: [e.target.value], kind: 'manual' }])}
                                      aria-label="Emparejar con un asiento"
                                    >
                                      <option value="">Emparejar…</option>
                                      {iguales.map((l) => (
                                        <option key={l.lineId} value={l.lineId}>
                                          {dm(l.date)} · {l.description.slice(0, 30)}
                                        </option>
                                      ))}
                                    </select>
                                  ) : null}
                                  <Button variant="outline" size="sm" onClick={() => abrirCrear(m)}>
                                    Crear asiento
                                  </Button>
                                </td>
                              </tr>
                            );
                          })}
                          {!resumen.bankOnly.length ? (
                            <tr>
                              <td className="p-3 text-center text-muted-foreground">Todo lo del banco tiene su asiento.</td>
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-xs text-muted-foreground">«Crear asiento» propone la cuenta según el concepto (comisiones → gastos bancarios). Tú la confirmas.</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="space-y-3 p-4 sm:p-6">
                    <div className="flex items-start justify-between">
                      <div>
                        <h2 className="text-lg font-semibold">Solo en tus libros</h2>
                        <p className="text-sm text-muted-foreground">Asientos que el banco aún no refleja</p>
                      </div>
                      <Badge variant="secondary">{resumen.bookOnly.length}</Badge>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[420px] text-sm">
                        <tbody>
                          {resumen.bookOnly.map((l) => (
                            <tr key={l.lineId} className="border-b">
                              <td className="p-2">{dm(l.date)}</td>
                              <td className="p-2">{l.description || '—'}</td>
                              <td className={`p-2 text-right tabular-nums ${colorMonto(l.amount)}`}>{money(l.amount)}</td>
                              <td className="p-2">
                                <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">En tránsito</Badge>
                              </td>
                            </tr>
                          ))}
                          {!resumen.bookOnly.length ? (
                            <tr>
                              <td className="p-3 text-center text-muted-foreground">Nada en tránsito.</td>
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-xs text-muted-foreground">Lo que el banco todavía no cobra o acredita queda en tránsito y pasa al mes siguiente.</p>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardContent className="space-y-3 p-4 sm:p-6">
                  <div>
                    <h2 className="text-lg font-semibold">Emparejados</h2>
                    <p className="text-sm text-muted-foreground">
                      {pairs.length} de {bank.length} conciliados · automáticos por monto y fecha (±3 días); los sugeridos (hasta 10 días) los confirmas tú.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                          <th className="p-2">Banco</th>
                          <th className="p-2">Concepto banco</th>
                          <th className="p-2 text-right">Monto</th>
                          <th className="p-2">Libros</th>
                          <th className="p-2">Asiento</th>
                          <th className="p-2">Cómo</th>
                          <th className="p-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {suggestions.map((p) => {
                          const m = bankByRow.get(p.bankRow)!;
                          const l = bookById.get(p.lineIds[0])!;
                          return (
                            <tr key={`s-${p.bankRow}`} className="border-b bg-amber-50">
                              <td className="p-2">{dm(m.date)}</td>
                              <td className="p-2">{m.concept}</td>
                              <td className={`p-2 text-right tabular-nums ${colorMonto(m.amount)}`}>{money(m.amount)}</td>
                              <td className="p-2">{dm(l.date)}</td>
                              <td className="p-2">{l.description}</td>
                              <td className="p-2">
                                <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">Sugerido</Badge>
                              </td>
                              <td className="p-2 text-right">
                                <Button size="sm" className="bg-green-600 hover:bg-green-700" onClick={() => setManual([...manual, { ...p, kind: 'manual' }])}>
                                  Confirmar
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                        {pairs.map((p) => {
                          const m = bankByRow.get(p.bankRow);
                          const l = bookById.get(p.lineIds[0]);
                          if (!m || !l) return null;
                          return (
                            <tr key={`p-${p.bankRow}`} className="border-b">
                              <td className="p-2">{dm(m.date)}</td>
                              <td className="p-2">{m.concept}</td>
                              <td className={`p-2 text-right tabular-nums ${colorMonto(m.amount)}`}>{money(m.amount)}</td>
                              <td className="p-2">{dm(l.date)}</td>
                              <td className="p-2">{l.description}</td>
                              <td className="p-2">
                                {p.kind === 'auto' ? <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Automático</Badge> : <Badge variant="secondary">Confirmado</Badge>}
                              </td>
                              <td className="p-2 text-right">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    if (p.kind === 'manual') setManual(manual.filter((x) => x.bankRow !== p.bankRow));
                                    else setSeparated([...separated, p.bankRow]);
                                  }}
                                >
                                  Separar
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">
                      Banco ajustado: {money(bankBalance)} {resumen.inTransit < 0 ? '−' : '+'} {money(Math.abs(resumen.inTransit))} = {money(resumen.adjustedBank)} · Libros: {money(books.bookBalance)}.{' '}
                      {resumen.bankOnly.length
                        ? `Si registras los ${resumen.bankOnly.length} movimientos de «Solo en el banco» (${money(resumen.bankOnlyTotal)}), la diferencia queda en ${money(resumen.residual)}.`
                        : Math.abs(resumen.unexplained) >= 0.01
                          ? 'Revisa el saldo final del banco: la diferencia no la explica ningún movimiento.'
                          : 'Todo cuadra: puedes cerrar la conciliación.'}
                    </p>
                    <Button onClick={() => setConfirm('cerrar')} disabled={!puedeCerrar || busy}>
                      Cerrar conciliación de {nombreMes(month)}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : null}

          {books && !fileName && !books.closed ? (
            <p className="text-sm text-muted-foreground">
              Descarga el estado de cuenta de {nombreMes(month)} desde la banca en línea (Excel o CSV) e impórtalo. Las columnas se reconocen solas; si no, las eliges.
            </p>
          ) : null}

          {books?.history.length ? (
            <Card>
              <CardContent className="p-4 sm:p-6">
                <h3 className="font-semibold">Conciliaciones cerradas de esta cuenta</h3>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[420px] text-sm">
                    <tbody>
                      {books.history.map((h) => (
                        <tr key={h.month} className="border-b">
                          <td className="p-2 capitalize">{nombreMes(h.month)}</td>
                          <td className="p-2 text-right tabular-nums">Banco $ {money(h.bankBalance)}</td>
                          <td className="p-2 text-right tabular-nums">En tránsito $ {money(h.inTransit)}</td>
                          <td className="p-2 text-right">{h.matched} conciliados</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </main>

      <AlertDialog open={!!crear} onOpenChange={(o) => !o && setCrear(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Crear asiento del movimiento bancario</AlertDialogTitle>
            <AlertDialogDescription>
              {crear ? `${dm(crear.movement.date)} · ${crear.movement.concept || 'Sin concepto'} · $ ${money(crear.movement.amount)}` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {crear ? (
            <div className="space-y-3">
              <div>
                <span className="mb-1 block text-xs text-muted-foreground">Contrapartida ({crear.movement.amount < 0 ? 'en qué se gastó' : 'de dónde vino'})</span>
                <SearchableSelect
                  items={counterAccounts.filter((a) => a.id !== accountId).map((a) => ({ value: a.id, label: `${a.code} · ${a.name}`, keywords: `${a.code} ${a.name}` }))}
                  value={crear.counterId}
                  onValueChange={(v) => setCrear({ ...crear, counterId: v })}
                  placeholder="Elige la cuenta"
                  triggerClassName="w-full"
                />
              </div>
              <div>
                <span className="mb-1 block text-xs text-muted-foreground">Descripción</span>
                <Input value={crear.description} maxLength={160} onChange={(e) => setCrear({ ...crear, description: e.target.value })} />
              </div>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy || !crear?.counterId}
              onClick={(e) => {
                e.preventDefault();
                void registrarAsiento();
              }}
            >
              Registrar asiento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === 'cerrar' ? `¿Cerrar la conciliación de ${nombreMes(month)}?` : `¿Reabrir la conciliación de ${nombreMes(month)}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'cerrar'
                ? `Se guardan ${pairs.length} movimientos conciliados. Lo que queda en tránsito ($ ${money(resumen?.inTransit ?? 0)}) aparecerá el próximo mes.`
                : 'Se borra el registro de esta conciliación (no los asientos). Tendrás que importar el estado de cuenta de nuevo.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void ejecutar()}>Confirmar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
