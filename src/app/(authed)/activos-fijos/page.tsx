'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { CATEGORIES, sriWarning, startMonth, suggestAccounts, type AssetCategory } from '@/lib/fixed-assets';

/** Activos fijos con depreciación mensual (prototipo 40 aprobado). */

type Account = { id: string; code: string; name: string; type: string };
type AssetRow = {
  id: string;
  nombre: string;
  categoria: AssetCategory;
  fechaUso: string;
  costo: number;
  residual: number;
  vidaUtilMeses: number;
  depAcumInicial: number;
  cuentaActivoId: string;
  cuentaDepAcumId: string;
  cuentaGastoId: string;
  compraRef?: string | null;
  bajaDesde?: string | null;
  acumulada: number;
  valorLibros: number;
  estado: 'depreciando' | 'depreciado' | 'baja';
  posted: number;
};
type Run = { month: string; entryId: string; status: string; total: number; count: number };
type Preview = {
  month: string;
  date: string;
  registered: { entryId: string; total: number } | null;
  preview: { items: Array<{ assetId: string; monto: number }>; lines: Array<{ accountCode: string; accountName: string; debe: number; haber: number }>; total: number } | null;
  message: string | null;
};

const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fecha = (iso: string) => iso.split('-').reverse().join('/');
const nombreMes = (ym: string) => new Intl.DateTimeFormat('es-EC', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-15T12:00:00Z`));
const vida = (meses: number) => (meses % 12 === 0 ? `${meses / 12} año${meses === 12 ? '' : 's'}` : `${meses} meses`);

const VACIO = {
  id: '',
  nombre: '',
  categoria: 'maquinaria' as AssetCategory,
  fechaUso: hoyEcuador(),
  costo: '',
  residual: '0',
  vidaAnios: String(CATEGORIES.maquinaria.minYears),
  depAcumInicial: '0',
  cuentaActivoId: '',
  cuentaDepAcumId: '',
  cuentaGastoId: '',
  compraRef: '',
};

function toIsoDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const t = String(value ?? '').trim();
  const dmy = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return t.slice(0, 10);
}

export default function ActivosFijosPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [month, setMonth] = useState(hoyEcuador().slice(0, 7));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [form, setForm] = useState<typeof VACIO | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: 'registrar' | 'revertir' } | { kind: 'baja'; asset: AssetRow }>(null);
  const [importErrors, setImportErrors] = useState<Array<{ row: number; error: string }>>([]);
  const [baja, setBaja] = useState({ fecha: hoyEcuador(), valorVenta: '0', cuentaCobroId: '', cuentaResultadoId: '' });

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    const res = await fetch(`/api/activos-fijos?companyId=${encodeURIComponent(companyId)}`, { headers: await headers() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast({ variant: 'destructive', title: 'Activos fijos', description: data.error });
      return;
    }
    setAssets(data.assets ?? []);
    setRuns(data.runs ?? []);
    setAccounts(data.accounts ?? []);
  }, [user, companyId, headers, toast]);

  const cargarPreview = useCallback(async () => {
    if (!user || !companyId) return;
    const res = await fetch(`/api/activos-fijos/depreciacion?companyId=${encodeURIComponent(companyId)}&month=${month}`, { headers: await headers() });
    const data = await res.json().catch(() => ({}));
    setPreview(res.ok ? data : null);
  }, [user, companyId, month, headers]);

  useEffect(() => {
    void cargar();
  }, [cargar]);
  useEffect(() => {
    void cargarPreview();
  }, [cargarPreview, assets]);

  const kpi = useMemo(() => {
    const activos = assets.filter((a) => a.estado !== 'baja');
    return {
      costo: activos.reduce((s, a) => s + a.costo, 0),
      acumulada: activos.reduce((s, a) => s + a.acumulada, 0),
      libros: activos.reduce((s, a) => s + a.valorLibros, 0),
      mes: preview?.registered?.total ?? preview?.preview?.total ?? 0,
    };
  }, [assets, preview]);

  const opciones = (type: string, filtro?: RegExp) =>
    accounts
      .filter((a) => a.type === type && (!filtro || filtro.test(a.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase())))
      .map((a) => ({ value: a.id, label: `${a.code} · ${a.name}`, keywords: `${a.code} ${a.name}` }));
  const codigo = (id: string) => accounts.find((a) => a.id === id)?.code ?? '—';

  const abrirNuevo = () => {
    const sug = suggestAccounts('maquinaria', accounts);
    setForm({ ...VACIO, ...sug });
  };
  const cambiarCategoria = (categoria: AssetCategory) => {
    if (!form) return;
    const sug = suggestAccounts(categoria, accounts);
    setForm({
      ...form,
      categoria,
      vidaAnios: String(CATEGORIES[categoria].minYears),
      cuentaActivoId: sug.cuentaActivoId || form.cuentaActivoId,
      cuentaDepAcumId: sug.cuentaDepAcumId || form.cuentaDepAcumId,
      cuentaGastoId: sug.cuentaGastoId || form.cuentaGastoId,
    });
  };
  const editar = (a: AssetRow) =>
    setForm({
      id: a.id,
      nombre: a.nombre,
      categoria: a.categoria,
      fechaUso: a.fechaUso,
      costo: String(a.costo),
      residual: String(a.residual),
      vidaAnios: String(a.vidaUtilMeses / 12),
      depAcumInicial: String(a.depAcumInicial),
      cuentaActivoId: a.cuentaActivoId,
      cuentaDepAcumId: a.cuentaDepAcumId,
      cuentaGastoId: a.cuentaGastoId,
      compraRef: a.compraRef ?? '',
    });
  const editado = form?.id ? assets.find((a) => a.id === form.id) : null;
  const soloNombre = !!editado && editado.posted > 0;

  const formMeses = form ? Math.round(Number(form.vidaAnios || 0) * 12) : 0;
  const formMensual = form && formMeses > 0 ? (Number(form.costo || 0) - Number(form.residual || 0)) / formMeses : 0;
  const aviso = form && formMeses > 0 ? sriWarning(form.categoria, formMeses) : null;

  const guardar = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const payload = {
        companyId,
        id: form.id || undefined,
        nombre: form.nombre,
        categoria: form.categoria,
        fechaUso: form.fechaUso,
        costo: Number(form.costo),
        residual: Number(form.residual || 0),
        vidaUtilMeses: formMeses,
        depAcumInicial: Number(form.depAcumInicial || 0),
        cuentaActivoId: form.cuentaActivoId,
        cuentaDepAcumId: form.cuentaDepAcumId,
        cuentaGastoId: form.cuentaGastoId,
        compraRef: form.compraRef,
      };
      const res = await fetch('/api/activos-fijos', { method: form.id ? 'PATCH' : 'POST', headers: await headers(), body: JSON.stringify(payload) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast({ title: form.id ? 'Activo actualizado' : 'Activo registrado', description: data.limited ? 'Ya tenía depreciación: solo se cambió el nombre y la compra vinculada.' : undefined });
      setForm(null);
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se guardó', description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const ejecutar = async () => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    setBusy(true);
    try {
      let res: Response;
      if (c.kind === 'baja') {
        res = await fetch('/api/activos-fijos/baja', {
          method: 'POST',
          headers: await headers(),
          body: JSON.stringify({ companyId, id: c.asset.id, fecha: baja.fecha, valorVenta: Number(baja.valorVenta) || 0, cuentaCobroId: baja.cuentaCobroId || null, cuentaResultadoId: baja.cuentaResultadoId }),
        });
      } else {
        res = await fetch('/api/activos-fijos/depreciacion', {
          method: c.kind === 'registrar' ? 'POST' : 'DELETE',
          headers: await headers(),
          body: JSON.stringify({ companyId, month }),
        });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast({ title: c.kind === 'baja' ? `Activo dado de baja · ${data.resultado >= 0 ? 'utilidad' : 'pérdida'} $ ${money(Math.abs(data.resultado ?? 0))}` : c.kind === 'registrar' ? 'Depreciación registrada' : 'Depreciación revertida' });
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const descargarPlantilla = async () => {
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Activos');
    sheet.columns = [
      { header: 'nombre', width: 32 },
      { header: 'categoria', width: 22 },
      { header: 'fecha_uso', width: 12 },
      { header: 'costo', width: 12 },
      { header: 'residual', width: 12 },
      { header: 'vida_util_anios', width: 14 },
      { header: 'dep_acumulada', width: 14 },
      { header: 'compra', width: 20 },
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.addRow(['Camioneta de reparto', 'vehiculos', '2025-02-01', 32000, 3200, 5, 0, '001-001-000123']);
    const ayuda = wb.addWorksheet('Categorías');
    ayuda.addRow(['categoria', 'descripción', 'límite SRI']).font = { bold: true };
    (Object.keys(CATEGORIES) as AssetCategory[]).forEach((k) => ayuda.addRow([k, CATEGORIES[k].label, `${CATEGORIES[k].maxRate}% anual`]));
    await downloadWorkbook(wb, 'plantilla-activos-fijos.xlsx');
  };

  const importar = async (file: File) => {
    setImportErrors([]);
    setBusy(true);
    try {
      const { readSheetObjects } = await import('@/lib/excel');
      const objetos = await readSheetObjects(await file.arrayBuffer(), { fileName: file.name, preferredSheet: 'Activos' });
      const key = (o: Record<string, unknown>, ...names: string[]) => {
        const found = Object.keys(o).find((k) => names.includes(k.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')));
        return found ? o[found] : undefined;
      };
      const rows = objetos
        .map((o, i) => ({
          row: i + 2,
          nombre: key(o, 'nombre', 'activo'),
          categoria: key(o, 'categoria'),
          fechaUso: toIsoDate(key(o, 'fechauso', 'fecha', 'enusodesde')),
          costo: Number(key(o, 'costo') ?? 0),
          residual: Number(key(o, 'residual', 'valorresidual') ?? 0),
          vidaUtilAnios: Number(key(o, 'vidautilanios', 'vidautil', 'anios') ?? 0),
          depAcumInicial: Number(key(o, 'depacumulada', 'depreciacionacumulada') ?? 0),
          compraRef: key(o, 'compra', 'factura'),
        }))
        .filter((r) => String(r.nombre ?? '').trim());
      const res = await fetch('/api/activos-fijos/importar', { method: 'POST', headers: await headers(), body: JSON.stringify({ companyId, rows }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setImportErrors(data.errors ?? []);
        throw new Error(data.error);
      }
      toast({ title: `${data.count} activos importados` });
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se importó', description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const meses = useMemo(() => {
    const hoy = hoyEcuador().slice(0, 7);
    const lista: string[] = [];
    let [y, m] = hoy.split('-').map(Number);
    for (let i = 0; i < 18; i += 1) {
      lista.push(`${y}-${String(m).padStart(2, '0')}`);
      m -= 1;
      if (!m) {
        m = 12;
        y -= 1;
      }
    }
    return lista;
  }, []);

  const estadoBadge = (a: AssetRow) =>
    a.estado === 'depreciando' ? (
      <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Depreciando</Badge>
    ) : a.estado === 'depreciado' ? (
      <Badge variant="secondary">Totalmente depreciado</Badge>
    ) : (
      <Badge variant="secondary">De baja desde {a.bajaDesde}</Badge>
    );

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-2 sm:px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div>
            <h1 className="font-headline text-xl font-semibold sm:text-2xl">Activos fijos</h1>
            <p className="text-sm text-muted-foreground">Registro de bienes y depreciación mensual en línea recta</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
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
          <Button variant="ghost" onClick={descargarPlantilla}>
            <Download className="mr-2 h-4 w-4" />
            Plantilla
          </Button>
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Upload className="mr-2 h-4 w-4" />
            Importar desde Excel
          </Button>
          <Button onClick={abrirNuevo}>+ Agregar activo</Button>
        </div>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-6">
        <div className="mx-auto max-w-7xl space-y-5">
          {importErrors.length ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              <b>No se importó nada. Corrige estas filas:</b>
              {importErrors.slice(0, 8).map((e) => (
                <div key={e.row}>
                  Fila {e.row}: {e.error}
                </div>
              ))}
              {importErrors.length > 8 ? <div>… y {importErrors.length - 8} más</div> : null}
            </div>
          ) : null}

          <Card>
            <CardContent className="space-y-4 p-4 sm:p-6">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  ['Costo total', kpi.costo],
                  ['Depreciación acumulada', kpi.acumulada],
                  ['Valor en libros', kpi.libros],
                  ['Depreciación del mes', kpi.mes],
                ].map(([l, v]) => (
                  <div key={String(l)} className="rounded-xl border p-3 sm:p-4">
                    <div className="text-xs text-muted-foreground">{l}</div>
                    <div className="mt-1 text-lg font-extrabold sm:text-2xl">$ {money(Number(v))}</div>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                      <th className="p-2">Activo</th>
                      <th className="p-2">Categoría</th>
                      <th className="p-2">En uso desde</th>
                      <th className="p-2 text-right">Costo</th>
                      <th className="p-2 text-right">Vida útil</th>
                      <th className="p-2 text-right">Mensual</th>
                      <th className="p-2 text-right">Acumulada</th>
                      <th className="p-2 text-right">Valor en libros</th>
                      <th className="p-2">Estado</th>
                      <th className="p-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {assets.map((a) => (
                      <tr key={a.id} className={`border-b ${a.estado !== 'depreciando' ? 'text-muted-foreground' : ''}`}>
                        <td className="p-2">
                          <b>{a.nombre}</b>
                          {a.residual ? <div className="text-xs text-muted-foreground">Residual $ {money(a.residual)}</div> : null}
                          {a.compraRef ? <div className="text-xs text-muted-foreground">Compra {a.compraRef}</div> : null}
                        </td>
                        <td className="p-2">{CATEGORIES[a.categoria]?.label ?? a.categoria}</td>
                        <td className="p-2">{fecha(a.fechaUso)}</td>
                        <td className="p-2 text-right tabular-nums">{money(a.costo)}</td>
                        <td className="p-2 text-right">{vida(a.vidaUtilMeses)}</td>
                        <td className="p-2 text-right tabular-nums">{a.estado === 'depreciando' ? money((a.costo - a.residual) / a.vidaUtilMeses) : '—'}</td>
                        <td className="p-2 text-right tabular-nums">{money(a.acumulada)}</td>
                        <td className="p-2 text-right tabular-nums">{money(a.valorLibros)}</td>
                        <td className="p-2">{estadoBadge(a)}</td>
                        <td className="whitespace-nowrap p-2 text-right">
                          <Button variant="ghost" size="sm" onClick={() => editar(a)}>
                            Editar
                          </Button>
                          {a.estado !== 'baja' ? (
                            <Button variant="ghost" size="sm" className="text-red-700" onClick={() => setConfirm({ kind: 'baja', asset: a })}>
                              Dar de baja
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                    {!assets.length ? (
                      <tr>
                        <td colSpan={10} className="p-6 text-center text-muted-foreground">
                          Aún no registras activos fijos. Agrégalos uno por uno o impórtalos desde Excel.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">
                Registrar un activo aquí no crea el asiento de compra: ese viene de Compras o de los saldos iniciales.
              </p>
            </CardContent>
          </Card>

          <div className={`grid gap-5 ${form ? 'lg:grid-cols-2' : ''}`}>
            <Card>
              <CardContent className="space-y-4 p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold capitalize">Depreciación de {nombreMes(month)}</h2>
                    <p className="text-sm text-muted-foreground">Un asiento con todos los activos · se registra el {preview ? fecha(preview.date) : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select className="h-9 rounded-md border bg-background px-2 text-sm" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Mes">
                      {meses.map((m) => (
                        <option key={m} value={m}>
                          {nombreMes(m)}
                        </option>
                      ))}
                    </select>
                    {preview?.registered ? (
                      <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Registrada</Badge>
                    ) : preview?.preview ? (
                      <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">Pendiente</Badge>
                    ) : null}
                  </div>
                </div>
                {preview?.registered ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
                    <span>
                      Registrada con el asiento <b>{preview.registered.entryId}</b> por $ {money(preview.registered.total)}. No se genera dos veces el mismo mes.
                    </span>
                    <Button variant="outline" size="sm" className="border-red-200 text-red-700" onClick={() => setConfirm({ kind: 'revertir' })} disabled={busy}>
                      Revertir
                    </Button>
                  </div>
                ) : preview?.preview ? (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[420px] text-sm">
                        <thead>
                          <tr className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                            <th className="p-2">Cuenta</th>
                            <th className="p-2 text-right">Debe</th>
                            <th className="p-2 text-right">Haber</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.preview.lines.map((l) => (
                            <tr key={`${l.accountCode}-${l.debe}`} className="border-b">
                              <td className="p-2">
                                <span className="font-mono text-xs text-muted-foreground">{l.accountCode}</span> {l.accountName}
                              </td>
                              <td className="p-2 text-right tabular-nums">{l.debe ? money(l.debe) : ''}</td>
                              <td className="p-2 text-right tabular-nums">{l.haber ? money(l.haber) : ''}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 bg-muted/50 font-semibold">
                            <td className="p-2">Totales ({preview.preview.items.length} activos)</td>
                            <td className="p-2 text-right tabular-nums">{money(preview.preview.total)}</td>
                            <td className="p-2 text-right tabular-nums">{money(preview.preview.total)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    <div className="flex justify-end">
                      <Button onClick={() => setConfirm({ kind: 'registrar' })} disabled={busy}>
                        Registrar depreciación
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{preview?.message ?? 'Calculando…'}</p>
                )}
                {runs.length ? (
                  <div className="text-xs text-muted-foreground">
                    Registradas:{' '}
                    {runs
                      .filter((r) => r.status === 'POSTED')
                      .slice(0, 12)
                      .map((r) => r.month)
                      .join(', ') || 'ninguna'}
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {form ? (
              <Card>
                <CardContent className="space-y-3 p-4 sm:p-6">
                  <h2 className="text-lg font-semibold">{form.id ? 'Editar activo' : 'Agregar activo'}</h2>
                  {soloNombre ? (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                      Ya tiene depreciación registrada: solo puedes cambiar el nombre y la compra vinculada.
                    </p>
                  ) : null}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs text-muted-foreground">Nombre</label>
                      <Input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} maxLength={120} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">Categoría</label>
                      <select
                        className="h-10 w-full rounded-md border bg-background px-2 text-sm"
                        value={form.categoria}
                        disabled={soloNombre}
                        onChange={(e) => cambiarCategoria(e.target.value as AssetCategory)}
                      >
                        {(Object.keys(CATEGORIES) as AssetCategory[]).map((k) => (
                          <option key={k} value={k}>
                            {CATEGORIES[k].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">Vida útil (años)</label>
                      <Input type="number" min="0.25" step="0.25" value={form.vidaAnios} disabled={soloNombre} onChange={(e) => setForm({ ...form, vidaAnios: e.target.value })} />
                      <p className="mt-1 text-xs text-muted-foreground">
                        Límite SRI: {CATEGORIES[form.categoria].maxRate}% anual (mínimo {CATEGORIES[form.categoria].minYears} años)
                      </p>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">Costo (sin IVA)</label>
                      <Input type="number" min="0" step="0.01" value={form.costo} disabled={soloNombre} onChange={(e) => setForm({ ...form, costo: e.target.value })} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">Valor residual</label>
                      <Input type="number" min="0" step="0.01" value={form.residual} disabled={soloNombre} onChange={(e) => setForm({ ...form, residual: e.target.value })} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">En uso desde</label>
                      <Input type="date" value={form.fechaUso} disabled={soloNombre} onChange={(e) => setForm({ ...form, fechaUso: e.target.value })} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">Depreciación acumulada al registrarlo</label>
                      <Input type="number" min="0" step="0.01" value={form.depAcumInicial} disabled={soloNombre} onChange={(e) => setForm({ ...form, depAcumInicial: e.target.value })} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs text-muted-foreground">Compra vinculada (opcional)</label>
                      <Input value={form.compraRef} placeholder="001-001-000123" onChange={(e) => setForm({ ...form, compraRef: e.target.value })} maxLength={80} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">Cuenta del activo</label>
                      <SearchableSelect items={opciones('ASSET')} value={form.cuentaActivoId} onValueChange={(v) => setForm({ ...form, cuentaActivoId: v })} disabled={soloNombre} placeholder="Activo" triggerClassName="w-full" />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">Depreciación acumulada</label>
                      <SearchableSelect items={opciones('ASSET', /depreciac/)} value={form.cuentaDepAcumId} onValueChange={(v) => setForm({ ...form, cuentaDepAcumId: v })} disabled={soloNombre} placeholder="Dep. acumulada" triggerClassName="w-full" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs text-muted-foreground">Gasto de depreciación</label>
                      <SearchableSelect items={opciones('EXPENSE')} value={form.cuentaGastoId} onValueChange={(v) => setForm({ ...form, cuentaGastoId: v })} disabled={soloNombre} placeholder="Gasto" triggerClassName="w-full" />
                    </div>
                  </div>
                  {formMensual > 0 ? (
                    <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                      Depreciación mensual: <b>$ {money(formMensual)}</b> (({money(Number(form.costo || 0))} − {money(Number(form.residual || 0))}) ÷ {formMeses} meses). Empieza en{' '}
                      {/^\d{4}-\d{2}-\d{2}$/.test(form.fechaUso) ? nombreMes(startMonth(form.fechaUso)) : '—'}.
                      {aviso ? <div className="mt-1 text-amber-800">{aviso}</div> : null}
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    Cuentas: activo {codigo(form.cuentaActivoId)} · dep. acumulada {codigo(form.cuentaDepAcumId)} · gasto {codigo(form.cuentaGastoId)}
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setForm(null)}>
                      Cancelar
                    </Button>
                    <Button onClick={guardar} disabled={busy}>
                      Guardar activo
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      </main>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === 'registrar'
                ? `¿Registrar la depreciación de ${nombreMes(month)}?`
                : confirm?.kind === 'revertir'
                  ? `¿Revertir la depreciación de ${nombreMes(month)}?`
                  : `¿Dar de baja «${confirm && 'asset' in confirm ? confirm.asset.nombre : ''}»?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'registrar'
                ? `Se registrará un asiento por $ ${money(preview?.preview?.total ?? 0)} con fecha ${preview ? fecha(preview.date) : ''}.`
                : confirm?.kind === 'revertir'
                  ? 'Se registrará el asiento contrario con la misma fecha y podrás generarla de nuevo.'
                  : confirm && 'asset' in confirm ? `Valor en libros $ ${money(confirm.asset.valorLibros)}. Se registra el asiento de baja con la utilidad o pérdida; deja de depreciarse desde el mes de la baja.` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirm?.kind === 'baja' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-sm">Fecha de baja
                <Input type="date" value={baja.fecha} onChange={(e) => setBaja({ ...baja, fecha: e.target.value })} />
              </label>
              <label className="space-y-1 text-sm">Valor de venta (0 si solo se da de baja)
                <Input inputMode="decimal" value={baja.valorVenta} onChange={(e) => setBaja({ ...baja, valorVenta: e.target.value })} />
              </label>
              {Number(baja.valorVenta) > 0 && (
                <label className="space-y-1 text-sm">Cuenta del cobro
                  <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={baja.cuentaCobroId} onChange={(e) => setBaja({ ...baja, cuentaCobroId: e.target.value })}>
                    <option value="">Elige caja o banco…</option>
                    {accounts.filter((a) => a.type === 'ASSET').map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                  </select>
                </label>
              )}
              <label className="space-y-1 text-sm">Cuenta de utilidad / pérdida
                <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={baja.cuentaResultadoId} onChange={(e) => setBaja({ ...baja, cuentaResultadoId: e.target.value })}>
                  <option value="">Elige la cuenta…</option>
                  {accounts.filter((a) => ['INCOME', 'EXPENSE'].includes(a.type)).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                </select>
              </label>
              <p className="col-span-2 text-sm text-muted-foreground">
                Resultado estimado: {(Number(baja.valorVenta) || 0) - confirm.asset.valorLibros >= 0 ? 'utilidad' : 'pérdida'} de $ {money(Math.abs((Number(baja.valorVenta) || 0) - confirm.asset.valorLibros))}
              </p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={confirm?.kind === 'baja' && (!baja.cuentaResultadoId || (Number(baja.valorVenta) > 0 && !baja.cuentaCobroId))} onClick={() => void ejecutar()}>Confirmar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
