'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, Upload } from 'lucide-react';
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
import {
  ISSUE_TEXT,
  MAX_ROUNDING,
  openingTotals,
  parseOpeningSheet,
  reviewOpeningRows,
  type OpeningAccount,
  type OpeningRowInput,
} from '@/lib/opening-balances';
import { DocumentosApertura } from './_components/documentos-apertura';

/** Saldos iniciales desde Excel → asiento de apertura (prototipo 41 aprobado). */

const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const STEPS = ['Plantilla', 'Subir archivo', 'Revisar', 'Registrar'];
const VISIBLE_ROWS = 200;

export default function SaldosInicialesPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [accounts, setAccounts] = useState<OpeningAccount[]>([]);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<OpeningRowInput[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [date, setDate] = useState(`${new Date().getFullYear()}-01-01`);
  const [roundingId, setRoundingId] = useState('');
  const [existing, setExisting] = useState<{ entryId: string; date: string; lineCount: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [done, setDone] = useState<{ entryId: string; lineCount: number } | null>(null);

  const getToken = useCallback(async () => (user ? user.getIdToken() : ''), [user]);
  const authHeaders = async () => ({ Authorization: `Bearer ${await user!.getIdToken()}` });

  useEffect(() => {
    if (!user || !companyId) return;
    (async () => {
      const res = await fetch(`/api/plan-cuentas?companyId=${encodeURIComponent(companyId)}`, { headers: await authHeaders() });
      const data = await res.json().catch(() => ({}));
      setAccounts(
        (data.cuentas ?? []).map((a: any) => ({
          id: a.id,
          code: String(a.code ?? ''),
          name: String(a.name ?? ''),
          type: a.type,
          isActive: a.isActive,
          acceptsEntries: a.acceptsEntries,
        }))
      );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, companyId]);

  useEffect(() => {
    if (!user || !companyId) return;
    (async () => {
      const res = await fetch(`/api/accounting/opening-balance?companyId=${encodeURIComponent(companyId)}&year=${year}`, {
        headers: await authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      setExisting(res.ok ? data.existing ?? null : null);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, companyId, year, done]);

  useEffect(() => {
    if (!roundingId && accounts.length) {
      const sugerida = accounts.find((a) => a.type === 'EQUITY' && a.acceptsEntries !== false && /acumulad/i.test(a.name));
      if (sugerida) setRoundingId(sugerida.id);
    }
  }, [accounts, roundingId]);

  const reviewed = useMemo(() => reviewOpeningRows(rows, accounts), [rows, accounts]);
  const totals = useMemo(() => openingTotals(reviewed), [reviewed]);
  const problemas = reviewed.filter((r) => r.issue && r.issue !== 'vacia');
  const visibles = [...problemas, ...reviewed.filter((r) => !r.issue || r.issue === 'vacia')].slice(0, VISIBLE_ROWS);
  const necesitaRedondeo = Math.abs(totals.difference) >= 0.01 && Math.abs(totals.difference) <= MAX_ROUNDING;
  const cuadra = Math.abs(totals.difference) < 0.01 || (necesitaRedondeo && !!roundingId);
  const listo = rows.length > 0 && totals.blocking === 0 && totals.valid > 0 && cuadra;
  const paso = done ? 4 : rows.length ? 3 : fileName ? 2 : 1;

  const opcionesCuenta = useMemo(
    () =>
      accounts
        .filter((a) => a.acceptsEntries !== false && a.isActive !== false && a.type !== 'INCOME' && a.type !== 'EXPENSE')
        .map((a) => ({ value: a.id, label: `${a.code} · ${a.name}`, keywords: `${a.code} ${a.name}` })),
    [accounts]
  );
  const opcionesPatrimonio = opcionesCuenta.filter((o) => accounts.find((a) => a.id === o.value)?.type === 'EQUITY');

  const descargarPlantilla = async () => {
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ContabFlow';
    const sheet = wb.addWorksheet('Saldos');
    sheet.columns = [
      { header: 'codigo', key: 'codigo', width: 14 },
      { header: 'cuenta', key: 'cuenta', width: 42 },
      { header: 'debe', key: 'debe', width: 14 },
      { header: 'haber', key: 'haber', width: 14 },
    ];
    sheet.getRow(1).font = { bold: true };
    // Se precarga el plan de cuentas de balance para que solo falten los montos.
    accounts
      .filter((a) => a.acceptsEntries !== false && a.isActive !== false && ['ASSET', 'LIABILITY', 'EQUITY'].includes(String(a.type)))
      .sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true }))
      .forEach((a) => sheet.addRow({ codigo: a.code, cuenta: a.name }));
    sheet.getColumn('debe').numFmt = '#,##0.00';
    sheet.getColumn('haber').numFmt = '#,##0.00';
    await downloadWorkbook(wb, 'plantilla-saldos-iniciales.xlsx');
  };

  const leerArchivo = async (file: File) => {
    setDone(null);
    setFileName(file.name);
    try {
      const { readSheetObjects } = await import('@/lib/excel');
      const objetos = await readSheetObjects(await file.arrayBuffer(), { fileName: file.name, preferredSheet: 'Saldos' });
      const { rows: leidas, errors } = parseOpeningSheet(objetos);
      // Las filas sin montos de la plantilla precargada se ignoran.
      setRows(leidas.filter((r) => !(r.debe === 0 && r.haber === 0)));
      setParseErrors(errors);
      if (!leidas.length) toast({ variant: 'destructive', title: 'El archivo no tiene filas con código.' });
    } catch (error: any) {
      setRows([]);
      toast({ variant: 'destructive', title: 'No se pudo leer el archivo', description: error?.message });
    }
  };

  const corregir = (row: number, accountId: string) =>
    setRows((prev) => prev.map((r) => (r.row === row ? { ...r, accountId } : r)));

  const registrar = async (replace = false) => {
    setSaving(true);
    try {
      const res = await fetch('/api/accounting/opening-balance', {
        method: 'POST',
        headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, year, date, rows, roundingAccountId: roundingId || undefined, replace }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setConfirmReplace(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'No se pudo registrar.');
      setDone({ entryId: data.entryId, lineCount: data.lineCount });
      toast({ title: data.replaced ? 'Asiento de apertura reemplazado' : 'Asiento de apertura registrado', description: `${data.lineCount} líneas.` });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se registró', description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-b bg-card px-4 py-2 sm:px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div>
            <h1 className="font-headline text-xl font-semibold sm:text-2xl">Saldos iniciales</h1>
            <p className="text-sm text-muted-foreground">Crea el asiento de apertura con los saldos de tu contabilidad anterior</p>
          </div>
        </div>
        <Button variant="outline" onClick={descargarPlantilla} disabled={!accounts.length}>
          <Download className="mr-2 h-4 w-4" />
          <span className="hidden sm:inline">Descargar plantilla Excel</span>
          <span className="sm:hidden">Plantilla</span>
        </Button>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {STEPS.map((nombre, i) => (
              <div
                key={nombre}
                className={`rounded-lg border px-3 py-2 text-sm ${
                  i + 1 < paso ? 'border-green-200 bg-green-50 text-green-800' : i + 1 === paso ? 'border-blue-300 bg-blue-50 text-blue-900' : 'text-muted-foreground'
                }`}
              >
                <b className="block text-[11px] uppercase tracking-wide">Paso {i + 1}</b>
                {nombre}
              </div>
            ))}
          </div>

          {existing && !done ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Ya registraste un asiento de apertura para {year} ({existing.lineCount} líneas, fecha {existing.date}). Si registras otro, lo
              reemplaza, pero solo después de que lo confirmes.
            </div>
          ) : null}

          <Card>
            <CardContent className="space-y-4 p-4 sm:p-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">Archivo</label>
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void leerArchivo(f);
                      e.target.value = '';
                    }}
                  />
                  <Button variant="outline" className="w-full justify-start" onClick={() => inputRef.current?.click()}>
                    <Upload className="mr-2 h-4 w-4" />
                    <span className="truncate">{fileName ? `${fileName} · ${rows.length} filas` : 'Subir Excel o CSV'}</span>
                  </Button>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">Fecha del asiento de apertura</label>
                  <Input
                    type="date"
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      const y = Number(e.target.value.slice(0, 4));
                      if (y) setYear(y);
                    }}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">Diferencia de redondeo (hasta $ {MAX_ROUNDING.toFixed(2)}) a</label>
                  <SearchableSelect items={opcionesPatrimonio} value={roundingId} onValueChange={setRoundingId} placeholder="Cuenta de patrimonio" />
                </div>
              </div>

              {parseErrors.length ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                  {parseErrors.slice(0, 5).map((e) => (
                    <div key={e}>{e}</div>
                  ))}
                  {parseErrors.length > 5 ? <div>… y {parseErrors.length - 5} más</div> : null}
                </div>
              ) : null}

              {rows.length ? (
                <>
                  {problemas.length ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      <b>
                        {problemas.length} fila{problemas.length === 1 ? '' : 's'} con problemas.
                      </b>{' '}
                      Corrígelas en el archivo y vuelve a subirlo, o elige otra cuenta aquí mismo. Las otras {totals.valid} filas están bien.
                    </div>
                  ) : (
                    <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">Todas las filas están bien.</div>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                          <th className="p-2">Fila</th>
                          <th className="p-2">Código</th>
                          <th className="p-2">Cuenta en ContabFlow</th>
                          <th className="p-2 text-right">Debe</th>
                          <th className="p-2 text-right">Haber</th>
                          <th className="p-2">Revisión</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibles.map((r) => (
                          <tr key={r.row} className={`border-b ${r.issue && r.issue !== 'vacia' ? 'bg-red-50' : ''}`}>
                            <td className="p-2">{r.row}</td>
                            <td className="p-2 font-mono text-xs">{r.code}</td>
                            <td className="p-2">{r.account ? r.account.name : <span className="text-red-700">{ISSUE_TEXT['no-existe']}</span>}</td>
                            <td className="p-2 text-right tabular-nums">{r.debe > 0 ? money(r.debe) : ''}</td>
                            <td className="p-2 text-right tabular-nums">{r.haber > 0 ? money(r.haber) : ''}</td>
                            <td className="p-2">
                              {!r.issue ? (
                                <Badge className="bg-green-100 text-green-800 hover:bg-green-100">OK</Badge>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant="destructive">{ISSUE_TEXT[r.issue]}</Badge>
                                  {['no-existe', 'grupo', 'inactiva', 'resultado'].includes(r.issue) ? (
                                    <SearchableSelect
                                      items={opcionesCuenta}
                                      value={r.accountId}
                                      onValueChange={(v) => corregir(r.row, v)}
                                      placeholder="Elegir cuenta"
                                      triggerClassName="h-8 w-56 text-xs"
                                    />
                                  ) : null}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                        {reviewed.length > VISIBLE_ROWS ? (
                          <tr>
                            <td colSpan={6} className="p-2 text-center text-xs text-muted-foreground">
                              … {reviewed.length - VISIBLE_ROWS} filas más (las que tienen problemas van primero)
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 bg-muted/50 font-semibold">
                          <td className="p-2" colSpan={3}>
                            Totales ({totals.valid} filas válidas)
                          </td>
                          <td className="p-2 text-right tabular-nums">{money(totals.debe)}</td>
                          <td className="p-2 text-right tabular-nums">{money(totals.haber)}</td>
                          <td className="p-2">
                            {Math.abs(totals.difference) < 0.01 ? (
                              <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Cuadra</Badge>
                            ) : necesitaRedondeo ? (
                              <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">Redondeo {money(totals.difference)}</Badge>
                            ) : (
                              <Badge variant="destructive">No cuadra: {money(totals.difference)}</Badge>
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Descarga la plantilla: ya trae tus cuentas de activo, pasivo y patrimonio. Llena el debe o el haber con los saldos al cierre
                  anterior y súbela. También acepta una sola columna «saldo», con negativos para el haber.
                </p>
              )}

              {done ? (
                <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
                  Asiento de apertura registrado ({done.lineCount} líneas).{' '}
                  <Link href="/libro-diario" className="font-semibold underline">
                    Ver en el Libro Diario
                  </Link>
                </div>
              ) : null}

              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">
                  Las cuentas de ingresos y gastos no van en la apertura: su resultado ya debe estar en el patrimonio.
                </p>
                <div className="flex gap-2">
                  {rows.length ? (
                    <Button variant="outline" onClick={() => inputRef.current?.click()}>
                      Volver a subir
                    </Button>
                  ) : null}
                  <Button onClick={() => registrar(false)} disabled={!listo || saving || !!done}>
                    {saving ? 'Registrando…' : 'Registrar asiento de apertura'}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {companyId && existing ? (
            <DocumentosApertura companyId={companyId} year={year} getToken={getToken} version={`${existing.date}-${existing.lineCount}-${done?.entryId ?? ''}`} />
          ) : null}
        </div>
      </main>

      <AlertDialog open={confirmReplace} onOpenChange={setConfirmReplace}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Reemplazar el asiento de apertura de {year}?</AlertDialogTitle>
            <AlertDialogDescription>
              Ya existe uno. Se reemplazarán todas sus líneas por las de este archivo. Queda registrado en la auditoría.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmReplace(false);
                void registrar(true);
              }}
            >
              Reemplazar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
