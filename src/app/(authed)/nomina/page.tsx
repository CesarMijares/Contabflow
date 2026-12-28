'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, Pencil, Plus, UserRoundCheck } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
  PAYROLL_ACCOUNTS,
  buildPayrollEntry,
  type Employee,
  type Novedades,
  type PayrollAccountKey,
  type PayrollLine,
  type PayrollParams,
  type PayrollTotals,
  type ResolvedAccount,
  GASTOS_RUBROS,
  type GastosDetalle,
} from '@/lib/payroll';

/** Nómina e IESS (ítem 43, prototipo p43 aprobado). */

type Cuenta = { id: string; code: string; name: string };
type Pago = { entryId: string; fecha: string; cuentaId: string; monto: number };
type Payload = {
  periodo: string;
  label: string;
  empresa: { nombre: string; ruc: string };
  approved: boolean;
  journalEntryId: string | null;
  pagos: Partial<Record<'netos' | 'iess', Pago>>;
  novedades: Record<string, Novedades>;
  params: PayrollParams & { patronalTotal: number; anioBase: number; exacto: boolean };
  region: 'sierra' | 'costa';
  parametros: Record<string, Partial<PayrollParams>>;
  lines: PayrollLine[];
  totals: PayrollTotals;
  employees: Employee[];
  roles: { id: string; status: string }[];
  pendientes: { id: string; nombre: string; decimoTercero: number; decimoCuarto: number }[];
  cuentasPago: Cuenta[];
  sugeridas?: Record<string, string>;
};
type Center = { id: string; code: string; name: string; active: boolean };

const money = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const mesActual = () => hoy().slice(0, 7);
const vacio: Omit<Employee, 'id'> = {
  nombre: '',
  cedula: '',
  correo: '',
  cargo: '',
  fechaIngreso: '',
  fechaSalida: null,
  sueldo: 0,
  centroCostoId: null,
  decimoTercero: 'acumulado',
  decimoCuarto: 'acumulado',
  fondosReserva: 'rol',
  cargas: 0,
  gastosProyectados: 0,
  activo: true,
};

const GASTOS_VACIOS: GastosDetalle = { vivienda: 0, salud: 0, educacion: 0, alimentacion: 0, vestimenta: 0, turismo: 0 };
const totalGastos = (f: Omit<Employee, 'id'>) => {
  const suma = Object.values(f.gastosDetalle ?? {}).reduce((s, v) => s + (Number(v) || 0), 0);
  return suma > 0 ? Math.round(suma * 100) / 100 : Number(f.gastosProyectados) || 0;
};
/** Fichas antiguas con un solo nombre: «Apellido1 Apellido2 Nombres» (con 4 o más palabras, 2 apellidos). */
function conApellidos<T extends Omit<Employee, 'id'>>(e: T): T {
  if (e.apellidos && e.nombres) return e;
  const p = String(e.nombre || '').trim().split(/\s+/).filter(Boolean);
  const corte = p.length >= 4 ? 2 : 1;
  return { ...e, apellidos: p.slice(0, corte).join(' '), nombres: p.slice(corte).join(' ') };
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border text-xs">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`px-3 py-1.5 ${value === v ? 'bg-[#1e61f0] font-semibold text-white' : 'bg-background text-muted-foreground hover:bg-muted'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block text-xs text-muted-foreground">
    <span className="mb-1 block">{label}</span>
    {children}
  </label>
);

const Kpi = ({ label, value, hint }: { label: string; value: string; hint: string }) => (
  <div className="rounded-xl border p-4">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className="mt-1 text-2xl font-extrabold tabular-nums">{value}</div>
    <div className="text-xs text-muted-foreground">{hint}</div>
  </div>
);

export default function NominaPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const [periodo, setPeriodo] = useState(mesActual());
  const [data, setData] = useState<Payload | null>(null);
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [novedades, setNovedades] = useState<Record<string, Novedades>>({});
  const [editNov, setEditNov] = useState<PayrollLine | null>(null);
  const [detalle, setDetalle] = useState<PayrollLine | null>(null);
  const [ficha, setFicha] = useState<(Omit<Employee, 'id'> & { id?: string }) | null>(null);
  const [centros, setCentros] = useState<Center[]>([]);
  const [confirmar, setConfirmar] = useState<'aprobar' | 'anular' | null>(null);
  const [pago, setPago] = useState<{ concepto: 'netos' | 'iess' | 'decimoTercero' | 'decimoCuarto'; fecha: string; cuentaId: string; empleadoIds?: string[] } | null>(null);
  const [params, setParams] = useState<Partial<PayrollParams>>({});

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    setCargando(true);
    try {
      const res = await fetch(`/api/nomina?companyId=${encodeURIComponent(companyId)}&periodo=${periodo}`, { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar la nómina.');
      setData(body);
      setNovedades(body.novedades ?? {});
      setParams(body.parametros?.[periodo.slice(0, 4)] ?? {});
    } catch (error: any) {
      setData(null);
      toast({ variant: 'destructive', title: 'Nómina', description: error?.message });
    } finally {
      setCargando(false);
    }
  }, [user, companyId, periodo, headers, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (!user || !companyId) return;
    void (async () => {
      const res = await fetch(`/api/centros-costo?companyId=${encodeURIComponent(companyId)}`, { headers: await headers() }).catch(() => null);
      if (res?.ok) setCentros(((await res.json()).centers ?? []).filter((c: Center) => c.active));
    })();
  }, [user, companyId, headers]);

  const enviar = async (url: string, method: string, body: Record<string, unknown>, ok: string) => {
    setOcupado(true);
    try {
      const res = await fetch(url, { method, headers: await headers(), body: JSON.stringify({ companyId, ...body }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'No se completó.');
      toast({ title: ok, description: json.entryId ? `Asiento ${json.entryId}.` : json.reversalId ? `Asiento ${json.reversalId}.` : undefined });
      await cargar();
      return true;
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const guardarNovedades = (next: Record<string, Novedades>) => enviar('/api/nomina', 'PUT', { periodo, novedades: next }, 'Novedades guardadas');

  const asiento = useMemo(() => {
    if (!data) return [];
    const accounts = Object.fromEntries(PAYROLL_ACCOUNTS.map((a) => [a.key, { id: a.id, code: a.code, name: a.name }])) as Record<PayrollAccountKey, ResolvedAccount>;
    return buildPayrollEntry(data.lines, accounts, data.label);
  }, [data]);
  const centroLabel = (id?: string | null) => centros.find((c) => c.id === id)?.code ?? (id ? id : '—');

  const descargarExcel = async () => {
    if (!data) return;
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const rol = wb.addWorksheet(`Rol ${data.periodo}`);
    rol.addRow([`Rol de pagos · ${data.label} · ${data.empresa.nombre}`]).font = { bold: true };
    rol.addRow([]);
    rol.addRow(['Empleado', 'Cédula', 'Días', 'Sueldo', 'Horas extra', 'Otros ingresos', '13.º', '14.º', 'F. reserva', 'Total ingresos', 'IESS 9,45 %', 'Ret. IR', 'Anticipos', 'Otros desc.', 'Neto']).font = { bold: true };
    data.lines.forEach((l) =>
      rol.addRow([l.nombre, l.cedula, l.dias, l.sueldoMes, l.horasExtra, l.otrosIngresos, l.decimoTerceroPagado, l.decimoCuartoPagado, l.fondosReservaPagado, l.totalIngresos, l.aportePersonal, l.retencionIr, l.anticipos, l.otrosDescuentos, l.neto])
    );
    const t = data.totals;
    rol.addRow(['Total', '', '', t.sueldos, t.horasExtra, t.otrosIngresos, t.decimoTerceroPagado, t.decimoCuartoPagado, t.fondosReservaPagado, t.totalIngresos, t.aportePersonal, t.retencionIr, t.anticipos, t.otrosDescuentos, t.neto]).font = { bold: true };
    rol.getColumn(1).width = 32;
    for (let c = 4; c <= 15; c++) rol.getColumn(c).numFmt = '#,##0.00';
    const iess = wb.addWorksheet('Planilla IESS');
    iess.addRow([`Resumen de planilla IESS · ${data.label}`]).font = { bold: true };
    iess.addRow(['Para copiar al portal del IESS. Si no coincide con la planilla del IESS, manda la del IESS.']);
    iess.addRow([]);
    iess.addRow(['Afiliado', 'Cédula', 'Días', 'Materia gravada', 'Personal', 'Patronal', 'Fondos de reserva', 'Total']).font = { bold: true };
    data.lines.forEach((l) => iess.addRow([l.nombre, l.cedula, l.dias, l.base, l.aportePersonal, l.aportePatronal, l.fondosReservaIess, l.aportePersonal + l.aportePatronal + l.fondosReservaIess]));
    iess.addRow(['Total', '', '', t.base, t.aportePersonal, t.aportePatronal, t.fondosReservaIess, t.iessPorPagar]).font = { bold: true };
    iess.getColumn(1).width = 32;
    iess.getColumn(2).width = 14;
    for (let c = 4; c <= 8; c++) iess.getColumn(c).numFmt = '#,##0.00';
    await downloadWorkbook(wb, `nomina-${data.periodo}.xlsx`);
  };

  const descargarPdf = async () => {
    if (!data) return;
    const { iessSummaryPdf } = await import('@/lib/payroll-pdf');
    const bytes = await iessSummaryPdf({ empresa: data.empresa.nombre, ruc: data.empresa.ruc, periodo: data.label, lines: data.lines, totals: data.totals });
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `planilla-iess-${data.periodo}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const guardarFicha = async () => {
    if (!ficha) return;
    const { id, ...employee } = ficha;
    const okk = await enviar('/api/nomina/empleados', id ? 'PATCH' : 'POST', { id, employee }, id ? 'Ficha actualizada' : 'Empleado creado');
    if (okk) setFicha(null);
  };

  const pagar = async () => {
    if (!pago) return;
    const okk = await enviar('/api/nomina/pagos', 'POST', { ...pago, periodo }, 'Pago registrado');
    if (okk) setPago(null);
  };

  const t = data?.totals;
  const aprobado = !!data?.approved;
  const enviarRoles = async () => {
    if (!companyId) return;
    setOcupado(true);
    try {
      const res = await fetch('/api/nomina/enviar-roles', {
        method: 'POST',
        headers: { ...(await headers()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, periodo }),
      });
      const r = await res.json().catch(() => null);
      if (!res.ok) throw new Error(r?.error || 'No se pudieron enviar los roles.');
      toast({ title: 'Roles enviados', description: `${r.enviados} correo(s) enviado(s)${r.sinCorreo ? `, ${r.sinCorreo} sin correo en su ficha` : ''}.` });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se enviaron los roles', description: error.message });
    } finally {
      setOcupado(false);
    }
  };
  const anio = periodo.slice(0, 4);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Nómina e IESS</h1>
            <p className="text-sm text-muted-foreground">
              Rol de pagos, beneficios, retención de IR y resumen de planilla
              {data ? ` · décimo cuarto régimen ${data.region === 'costa' ? 'Costa/Galápagos' : 'Sierra/Amazonía'} · SBU ${data.params.anioBase} USD ${money(data.params.sbu)}` : ''}
            </p>
          </div>
        </div>
        <Input type="month" className="h-9 w-44" value={periodo} onChange={(e) => e.target.value && setPeriodo(e.target.value)} aria-label="Periodo del rol" />
      </header>

      <main className="flex-1 space-y-4 overflow-auto p-4 sm:p-6">
        {cargando && !data ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}
        {data && t ? (
          <Tabs defaultValue="rol">
            <TabsList>
              <TabsTrigger value="rol">Rol del mes</TabsTrigger>
              <TabsTrigger value="empleados">Empleados ({data.employees.length})</TabsTrigger>
              <TabsTrigger value="beneficios">Décimos acumulados</TabsTrigger>
              <TabsTrigger value="parametros">Parámetros</TabsTrigger>
            </TabsList>

            <TabsContent value="rol" className="space-y-4">
              <Card>
                <CardContent className="space-y-4 p-4 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold">Rol de {data.label}</h2>
                      <p className="text-sm text-muted-foreground">
                        {aprobado ? `Aprobado · asiento ${data.journalEntryId}` : 'Borrador: se recalcula con las fichas y novedades actuales.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" onClick={descargarExcel} disabled={!data.lines.length}>
                        <Download className="mr-2 h-4 w-4" /> Excel
                      </Button>
                      <Button variant="outline" onClick={descargarPdf} disabled={!data.lines.length}>
                        <FileText className="mr-2 h-4 w-4" /> PDF planilla IESS
                      </Button>
                      {aprobado && (
                        <Button variant="outline" onClick={() => void enviarRoles()} disabled={ocupado || !data.lines.length}>
                          Enviar roles por correo
                        </Button>
                      )}
                      {aprobado ? (
                        <Button variant="outline" disabled={ocupado || Object.keys(data.pagos).length > 0} onClick={() => setConfirmar('anular')}>
                          Anular aprobación
                        </Button>
                      ) : (
                        <Button className="bg-[#1e61f0] hover:bg-[#1e61f0]/90" disabled={ocupado || !data.lines.length} onClick={() => setConfirmar('aprobar')}>
                          Aprobar rol y contabilizar
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      ['1 · Borrador', 'Calculado con novedades del mes', true, !aprobado],
                      ['2 · Aprobado', 'Genera el asiento y las provisiones', aprobado, false],
                      ['3 · Pagado', 'Netos e IESS desde caja o bancos', !!data.pagos.netos && !!data.pagos.iess, aprobado && !(data.pagos.netos && data.pagos.iess)],
                    ].map(([titulo, sub, done, cur]) => (
                      <div
                        key={String(titulo)}
                        className={`rounded-lg border px-3 py-2 text-sm ${done ? 'border-green-200 bg-green-50 text-green-900' : cur ? 'border-blue-300 bg-blue-50 text-blue-900' : 'text-muted-foreground'}`}
                      >
                        <b className="block text-[11px] uppercase tracking-wide">{titulo}</b>
                        {sub}
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Kpi label="Ingresos del rol" value={money(t.totalIngresos)} hint={`materia gravada IESS ${money(t.base)}`} />
                    <Kpi label="Neto a pagar" value={money(t.neto)} hint={`a ${t.empleados} empleados`} />
                    <Kpi label="IESS por pagar" value={money(t.iessPorPagar)} hint="vence el 15 del mes siguiente" />
                    <Kpi label="Costo empresa del mes" value={money(t.costoEmpresa)} hint="sueldos + patronal + beneficios" />
                  </div>

                  {!data.params.exacto ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      No hay parámetros oficiales cargados para {anio}: se usan los de {data.params.anioBase}. Revísalos en la pestaña Parámetros.
                    </div>
                  ) : null}

                  {data.lines.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[1100px] text-sm">
                        <thead>
                          <tr className="border-b bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                            <th className="p-2">Empleado</th>
                            <th className="p-2 text-right">Días</th>
                            <th className="p-2 text-right">Sueldo</th>
                            <th className="p-2 text-right">Extras y otros</th>
                            <th className="p-2 text-right">13.º</th>
                            <th className="p-2 text-right">14.º</th>
                            <th className="p-2 text-right">F. reserva</th>
                            <th className="p-2 text-right">Total ingresos</th>
                            <th className="p-2 text-right">IESS 9,45 %</th>
                            <th className="p-2 text-right">Ret. IR</th>
                            <th className="p-2 text-right">Otros desc.</th>
                            <th className="p-2 text-right">Neto</th>
                            <th className="p-2" />
                          </tr>
                        </thead>
                        <tbody>
                          {data.lines.map((l) => {
                            const emp = data.employees.find((e) => e.id === l.employeeId);
                            return (
                              <tr key={l.employeeId} className="border-b">
                                <td className="p-2">
                                  <button type="button" className="text-left font-semibold hover:underline" onClick={() => setDetalle(l)}>
                                    {l.nombre}
                                  </button>
                                  <div className="text-xs text-muted-foreground">{l.cargo}</div>
                                </td>
                                <td className="p-2 text-right tabular-nums">{l.dias}</td>
                                <td className="p-2 text-right tabular-nums">{money(l.sueldoMes)}</td>
                                <td className="p-2 text-right tabular-nums">{l.horasExtra + l.otrosIngresos ? money(l.horasExtra + l.otrosIngresos) : '—'}</td>
                                <td className="p-2 text-right tabular-nums">{l.decimoTerceroPagado ? money(l.decimoTerceroPagado) : <Badge variant="outline">acumula</Badge>}</td>
                                <td className="p-2 text-right tabular-nums">{l.decimoCuartoPagado ? money(l.decimoCuartoPagado) : <Badge variant="outline">acumula</Badge>}</td>
                                <td className="p-2 text-right tabular-nums">
                                  {l.fondosReservaPagado ? (
                                    money(l.fondosReservaPagado)
                                  ) : l.fondosReservaIess ? (
                                    <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">al IESS</Badge>
                                  ) : (
                                    <Badge variant="outline">{emp?.fondosReserva ? '< 1 año' : '—'}</Badge>
                                  )}
                                </td>
                                <td className="p-2 text-right font-semibold tabular-nums">{money(l.totalIngresos)}</td>
                                <td className="p-2 text-right tabular-nums">{money(l.aportePersonal)}</td>
                                <td className="p-2 text-right tabular-nums">{l.retencionIr ? money(l.retencionIr) : '—'}</td>
                                <td className="p-2 text-right tabular-nums">{l.anticipos + l.otrosDescuentos ? money(l.anticipos + l.otrosDescuentos) : '—'}</td>
                                <td className="p-2 text-right font-semibold tabular-nums">{money(l.neto)}</td>
                                <td className="p-2 text-right">
                                  {!aprobado ? (
                                    <Button size="sm" variant="ghost" onClick={() => setEditNov(l)} aria-label={`Novedades de ${l.nombre}`}>
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                  ) : null}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-muted/40 font-bold">
                            <td className="p-2">Total · {t.empleados} empleados</td>
                            <td />
                            <td className="p-2 text-right tabular-nums">{money(t.sueldos)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.horasExtra + t.otrosIngresos)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.decimoTerceroPagado)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.decimoCuartoPagado)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.fondosReservaPagado)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.totalIngresos)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.aportePersonal)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.retencionIr)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.anticipos + t.otrosDescuentos)}</td>
                            <td className="p-2 text-right tabular-nums">{money(t.neto)}</td>
                            <td />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                      <UserRoundCheck className="mx-auto mb-2 h-8 w-8" />
                      No hay empleados con días trabajados en {data.label}. Agrégalos en la pestaña Empleados.
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Hora = sueldo ÷ 240; suplementarias +50 %, extraordinarias +100 %. Los décimos y los fondos de reserva no aportan al IESS ni pagan IR.
                    «Acumula» = se provisiona y se paga en su fecha (13.º hasta el 24 de diciembre; 14.º Sierra hasta el 15 de agosto, Costa hasta el 15 de marzo).
                    Pulsa un nombre para ver el detalle y la retención de IR.
                  </p>
                </CardContent>
              </Card>

              {aprobado ? (
                <Card>
                  <CardContent className="grid gap-3 p-4 sm:grid-cols-2 sm:p-6">
                    {(['netos', 'iess'] as const).map((c) => {
                      const hecho = data.pagos[c];
                      const monto = c === 'netos' ? t.neto : t.iessPorPagar;
                      return (
                        <div key={c} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                          <div>
                            <b>{c === 'netos' ? 'Sueldos netos' : 'Planilla del IESS'}</b> · {money(monto)}
                            <div className="text-xs text-muted-foreground">
                              {hecho ? `Pagado el ${hecho.fecha} · asiento ${hecho.entryId}` : c === 'netos' ? 'Debe Sueldos por pagar · Haber caja o bancos' : 'Debe IESS por pagar · Haber caja o bancos'}
                            </div>
                          </div>
                          {hecho ? (
                            <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Pagado</Badge>
                          ) : (
                            <Button size="sm" disabled={ocupado} onClick={() => setPago({ concepto: c, fecha: hoy(), cuentaId: data.sugeridas?.[c === 'iess' ? 'iess' : 'nomina'] || data.cuentasPago[0]?.id || '' })}>
                              Registrar pago
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardContent className="grid gap-6 p-4 sm:p-6 lg:grid-cols-2">
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Resumen de planilla IESS · {data.label}</h3>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                          <th className="p-2">Afiliado</th>
                          <th className="p-2">Cédula</th>
                          <th className="p-2 text-right">Materia gravada</th>
                          <th className="p-2 text-right">Personal</th>
                          <th className="p-2 text-right">Patronal</th>
                          <th className="p-2 text-right">F. reserva</th>
                          <th className="p-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.lines.map((l) => (
                          <tr key={l.employeeId} className="border-b">
                            <td className="p-2">{l.nombre}</td>
                            <td className="p-2 font-mono text-xs">{l.cedula}</td>
                            <td className="p-2 text-right tabular-nums">{money(l.base)}</td>
                            <td className="p-2 text-right tabular-nums">{money(l.aportePersonal)}</td>
                            <td className="p-2 text-right tabular-nums">{money(l.aportePatronal)}</td>
                            <td className="p-2 text-right tabular-nums">{l.fondosReservaIess ? money(l.fondosReservaIess) : '—'}</td>
                            <td className="p-2 text-right font-semibold tabular-nums">{money(l.aportePersonal + l.aportePatronal + l.fondosReservaIess)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-muted/40 font-bold">
                          <td className="p-2">Total</td>
                          <td />
                          <td className="p-2 text-right tabular-nums">{money(t.base)}</td>
                          <td className="p-2 text-right tabular-nums">{money(t.aportePersonal)}</td>
                          <td className="p-2 text-right tabular-nums">{money(t.aportePatronal)}</td>
                          <td className="p-2 text-right tabular-nums">{money(t.fondosReservaIess)}</td>
                          <td className="p-2 text-right tabular-nums">{money(t.iessPorPagar)}</td>
                        </tr>
                      </tfoot>
                    </table>
                    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      <b>Esto no reemplaza al portal del IESS.</b> El aviso de entrada y salida, las novedades y el pago de la planilla siguen en el portal. Si las cifras no
                      coinciden con la planilla que genera el IESS, manda la del IESS.
                    </div>
                  </div>
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">{aprobado ? 'Asiento del rol' : 'Asiento al aprobar el rol'}</h3>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                          <th className="p-2">Cuenta</th>
                          <th className="p-2">Centro</th>
                          <th className="p-2 text-right">Debe</th>
                          <th className="p-2 text-right">Haber</th>
                        </tr>
                      </thead>
                      <tbody>
                        {asiento.map((l, i) => (
                          <tr key={i} className="border-b">
                            <td className={`p-2 ${l.haber ? 'pl-6' : ''}`}>{l.accountName}</td>
                            <td className="p-2">{l.centroCostoId ? <Badge variant="outline">{centroLabel(l.centroCostoId)}</Badge> : '—'}</td>
                            <td className="p-2 text-right tabular-nums">{l.debe ? money(l.debe) : ''}</td>
                            <td className="p-2 text-right tabular-nums">{l.haber ? money(l.haber) : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-muted/40 font-bold">
                          <td className="p-2">Total</td>
                          <td />
                          <td className="p-2 text-right tabular-nums">{money(asiento.reduce((s, l) => s + l.debe, 0))}</td>
                          <td className="p-2 text-right tabular-nums">{money(asiento.reduce((s, l) => s + l.haber, 0))}</td>
                        </tr>
                      </tfoot>
                    </table>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Si la empresa ya tiene cuentas equivalentes (por ejemplo «Sueldos por pagar») se usan; las que falten se crean solas al aprobar.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="empleados">
              <Card>
                <CardContent className="space-y-3 p-4 sm:p-6">
                  <div className="flex justify-between gap-3">
                    <p className="text-sm text-muted-foreground">Las fichas no se borran: para una salida, pon la fecha de salida (entra proporcional en ese rol).</p>
                    <Button onClick={() => setFicha({ ...vacio })}>
                      <Plus className="mr-2 h-4 w-4" /> Nuevo empleado
                    </Button>
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th className="p-2">Empleado</th>
                        <th className="p-2">Cédula</th>
                        <th className="p-2">Ingreso</th>
                        <th className="p-2 text-right">Sueldo</th>
                        <th className="p-2">13.º / 14.º</th>
                        <th className="p-2">F. reserva</th>
                        <th className="p-2">Centro</th>
                        <th className="p-2">Estado</th>
                        <th className="p-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.employees.map((e) => (
                        <tr key={e.id} className="border-b">
                          <td className="p-2 font-semibold">
                            {e.nombre}
                            <div className="text-xs font-normal text-muted-foreground">{e.cargo}</div>
                          </td>
                          <td className="p-2 font-mono text-xs">{e.cedula}</td>
                          <td className="p-2">{e.fechaIngreso}</td>
                          <td className="p-2 text-right tabular-nums">{money(e.sueldo)}</td>
                          <td className="p-2 text-xs">
                            {e.decimoTercero} / {e.decimoCuarto}
                          </td>
                          <td className="p-2 text-xs">{e.fondosReserva === 'rol' ? 'en el rol' : 'al IESS'}</td>
                          <td className="p-2">{e.centroCostoId ? <Badge variant="outline">{centroLabel(e.centroCostoId)}</Badge> : '—'}</td>
                          <td className="p-2">
                            {e.fechaSalida ? <Badge variant="outline">Salida {e.fechaSalida}</Badge> : e.activo ? <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Activo</Badge> : <Badge variant="outline">Inactivo</Badge>}
                          </td>
                          <td className="p-2 text-right">
                            <Button size="sm" variant="ghost" onClick={() => setFicha(conApellidos({ ...e }))} aria-label={`Editar ${e.nombre}`}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!data.employees.length ? <p className="py-6 text-center text-sm text-muted-foreground">Aún no hay empleados.</p> : null}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="beneficios">
              <Card>
                <CardContent className="space-y-3 p-4 sm:p-6">
                  <p className="text-sm text-muted-foreground">
                    Saldo de los décimos acumulados en los roles aprobados, menos lo ya pagado. Al pagar, se debita la provisión y se acredita caja o bancos.
                  </p>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                        <th className="p-2">Empleado</th>
                        <th className="p-2 text-right">Décimo tercero</th>
                        <th className="p-2 text-right">Décimo cuarto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.pendientes.map((p) => (
                        <tr key={p.id} className="border-b">
                          <td className="p-2">{p.nombre}</td>
                          <td className="p-2 text-right tabular-nums">{money(p.decimoTercero)}</td>
                          <td className="p-2 text-right tabular-nums">{money(p.decimoCuarto)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!data.pendientes.length ? <p className="py-4 text-center text-sm text-muted-foreground">No hay décimos acumulados por pagar.</p> : null}
                  <div className="flex flex-wrap gap-2">
                    {(['decimoTercero', 'decimoCuarto'] as const).map((c) => (
                      <Button
                        key={c}
                        variant="outline"
                        disabled={ocupado || !data.pendientes.some((p) => p[c] > 0)}
                        onClick={() =>
                          setPago({
                            concepto: c,
                            fecha: hoy(),
                            cuentaId: data.sugeridas?.nomina || data.cuentasPago[0]?.id || '',
                            empleadoIds: data.pendientes.filter((p) => p[c] > 0).map((p) => p.id),
                          })
                        }
                      >
                        Pagar {c === 'decimoTercero' ? 'décimo tercero' : 'décimo cuarto'}
                      </Button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="parametros">
              <Card>
                <CardContent className="space-y-4 p-4 sm:p-6">
                  <Field label="Régimen del décimo cuarto">
                    <Seg
                      value={data.region}
                      options={[
                        ['sierra', 'Sierra y Amazonía (ago–jul)'],
                        ['costa', 'Costa y Galápagos (mar–feb)'],
                      ]}
                      onChange={(region) => void enviar('/api/nomina/config', 'PUT', { region }, 'Régimen actualizado')}
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-4">
                    {(
                      [
                        ['sbu', 'Salario básico (USD)'],
                        ['canasta', 'Canasta básica de enero (USD)'],
                        ['personal', 'Aporte personal %'],
                        ['patronal', 'Aporte patronal IESS %'],
                        ['iece', 'IECE %'],
                        ['secap', 'SECAP %'],
                        ['fondosReserva', 'Fondos de reserva %'],
                      ] as [keyof PayrollParams, string][]
                    ).map(([k, label]) => (
                      <Field key={k} label={label}>
                        <Input
                          inputMode="decimal"
                          value={String(params[k] ?? (data.params as any)[k])}
                          onChange={(e) => setParams((p) => ({ ...p, [k]: e.target.value.replace(',', '.') }))}
                        />
                      </Field>
                    ))}
                  </div>
                  <label className="flex items-center gap-3 text-sm">
                    <Switch checked={Boolean(params.decimosAportan ?? data.params.decimosAportan)} onCheckedChange={(v) => setParams((p) => ({ ...p, decimosAportan: v }))} />
                    Los décimos aportan al IESS en {anio}
                    <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">ley en trámite</Badge>
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Hoy los décimos no aportan (art. 112 del Código del Trabajo). Enciéndelo solo si la reforma se publica en el Registro Oficial y rige para {anio}.
                    Los cambios aplican a los roles en borrador; los aprobados no cambian.
                  </p>
                  <Button disabled={ocupado} onClick={() => void enviar('/api/nomina/config', 'PUT', { parametros: { [anio]: params } }, `Parámetros ${anio} guardados`)}>
                    Guardar parámetros {anio}
                  </Button>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        ) : null}
      </main>

      <Dialog open={!!editNov} onOpenChange={(o) => !o && setEditNov(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novedades de {editNov?.nombre} · {data?.label}</DialogTitle>
          </DialogHeader>
          {editNov ? (
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  ['dias', `Días trabajados (calculados: ${editNov.dias})`],
                  ['horas50', 'Horas suplementarias (+50 %)'],
                  ['horas100', 'Horas extraordinarias (+100 %)'],
                  ['otrosIngresos', 'Bonos y comisiones gravados'],
                  ['anticipos', 'Anticipos a descontar'],
                  ['otrosDescuentos', 'Otros descuentos (p. ej. préstamo IESS)'],
                ] as [keyof Novedades, string][]
              ).map(([k, label]) => (
                <Field key={k} label={label}>
                  <Input
                    inputMode="decimal"
                    value={novedades[editNov.employeeId]?.[k] === undefined ? '' : String(novedades[editNov.employeeId]?.[k])}
                    onChange={(e) => {
                      const v = e.target.value.replace(',', '.');
                      setNovedades((all) => {
                        const cur = { ...(all[editNov.employeeId] ?? {}) } as Record<string, unknown>;
                        if (v === '') delete cur[k];
                        else cur[k] = v;
                        return { ...all, [editNov.employeeId]: cur as Novedades };
                      });
                    }}
                  />
                </Field>
              ))}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditNov(null)}>
              Cancelar
            </Button>
            <Button
              disabled={ocupado}
              onClick={async () => {
                if (await guardarNovedades(novedades)) setEditNov(null);
              }}
            >
              Guardar y recalcular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!detalle} onOpenChange={(o) => !o && setDetalle(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{detalle?.nombre} · {data?.label}</DialogTitle>
          </DialogHeader>
          {detalle ? (
            <div className="space-y-1 text-sm">
              {(
                [
                  ['Sueldo del mes', detalle.sueldoMes],
                  ['Horas extra', detalle.horasExtra],
                  ['Bonos y comisiones', detalle.otrosIngresos],
                  ['Materia gravada IESS', detalle.base],
                  ['Décimo tercero del mes', detalle.decimoTercero],
                  ['Décimo cuarto del mes', detalle.decimoCuarto],
                  ['Provisión de vacaciones', detalle.vacaciones],
                  ['Fondos de reserva', detalle.fondosReserva],
                  ['Aporte patronal (lo paga la empresa)', detalle.aportePatronal],
                ] as [string, number][]
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b py-1">
                  <span>{k}</span>
                  <b className="tabular-nums">{money(v)}</b>
                </div>
              ))}
              <h4 className="pt-3 text-xs font-bold uppercase tracking-wide text-muted-foreground">Retención de IR (tabla {detalle.ir.tablaAnio})</h4>
              {(
                [
                  ['Ingresos gravados proyectados del año', detalle.ir.ingresosProyectados],
                  ['(−) Aporte personal proyectado', detalle.ir.aporteProyectado],
                  ['Base imponible anual', detalle.ir.baseAnual],
                  [`Impuesto según tabla (fracción ${money(detalle.ir.tramo)})`, detalle.ir.impuestoAnual],
                  [`(−) Rebaja gastos personales (18 %, tope ${money(detalle.ir.topeGastos)})`, detalle.ir.rebaja],
                  ['Impuesto anual a retener', detalle.ir.impuestoNeto],
                  ['Retenido antes de este mes', detalle.ir.retenidoAntes],
                  [`Retención del mes (lo que falta ÷ ${detalle.ir.mesesRestantes} meses)`, detalle.retencionIr],
                ] as [string, number][]
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b py-1">
                  <span>{k}</span>
                  <b className="tabular-nums">{money(v)}</b>
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">
                Los meses del año sin rol aprobado en ContabFlow se asumen con el sueldo actual y su parte del impuesto ya retenida. Si el empleado tuvo otro empleador este
                año, ajusta con el Formulario 107 de ese empleador.
              </p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Sheet open={!!ficha} onOpenChange={(o) => !o && setFicha(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{ficha?.id ? 'Ficha del empleado' : 'Nuevo empleado'}</SheetTitle>
          </SheetHeader>
          {ficha ? (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Apellidos">
                  <Input value={ficha.apellidos ?? ''} onChange={(e) => setFicha({ ...ficha, apellidos: e.target.value })} />
                </Field>
                <Field label="Nombres">
                  <Input value={ficha.nombres ?? ''} onChange={(e) => setFicha({ ...ficha, nombres: e.target.value })} />
                </Field>
                <Field label="Cédula">
                  <Input inputMode="numeric" value={ficha.cedula} onChange={(e) => setFicha({ ...ficha, cedula: e.target.value })} />
                </Field>
                <Field label="Correo (para enviarle su rol de pago)">
                  <Input type="email" value={ficha.correo ?? ''} onChange={(e) => setFicha({ ...ficha, correo: e.target.value })} />
                </Field>
                <Field label="Cargo">
                  <Input value={ficha.cargo ?? ''} onChange={(e) => setFicha({ ...ficha, cargo: e.target.value })} />
                </Field>
                <Field label="Sueldo mensual">
                  <Input inputMode="decimal" value={ficha.sueldo ? String(ficha.sueldo) : ''} onChange={(e) => setFicha({ ...ficha, sueldo: Number(e.target.value.replace(',', '.')) || 0 })} />
                </Field>
                <Field label="Fecha de ingreso">
                  <Input type="date" value={ficha.fechaIngreso} onChange={(e) => setFicha({ ...ficha, fechaIngreso: e.target.value })} />
                </Field>
                <Field label="Fecha de salida">
                  <Input type="date" value={ficha.fechaSalida ?? ''} onChange={(e) => setFicha({ ...ficha, fechaSalida: e.target.value || null })} />
                </Field>
              </div>
              {centros.length ? (
                <Field label="Centro de costo">
                  <select
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm text-foreground"
                    value={ficha.centroCostoId ?? ''}
                    onChange={(e) => setFicha({ ...ficha, centroCostoId: e.target.value || null })}
                  >
                    <option value="">Sin centro</option>
                    {centros.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
              <Field label="Décimo tercero">
                <Seg value={ficha.decimoTercero} options={[['mensual', 'Mensual'], ['acumulado', 'Acumulado']]} onChange={(v) => setFicha({ ...ficha, decimoTercero: v })} />
              </Field>
              <Field label="Décimo cuarto">
                <Seg value={ficha.decimoCuarto} options={[['mensual', 'Mensual'], ['acumulado', 'Acumulado']]} onChange={(v) => setFicha({ ...ficha, decimoCuarto: v })} />
              </Field>
              <Field label="Fondos de reserva (desde el mes 13)">
                <Seg value={ficha.fondosReserva} options={[['rol', 'En el rol'], ['iess', 'Al IESS']]} onChange={(v) => setFicha({ ...ficha, fondosReserva: v })} />
              </Field>
              <h4 className="pt-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Impuesto a la renta</h4>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Cargas familiares (0 a 5)">
                  <Input inputMode="numeric" value={String(ficha.cargas)} onChange={(e) => setFicha({ ...ficha, cargas: Number(e.target.value) || 0 })} />
                </Field>
                <Field label="Gastos personales proyectados (total)">
                  <Input inputMode="decimal" readOnly value={money(totalGastos(ficha))} className="bg-muted" />
                </Field>
              </div>
              <p className="text-xs text-muted-foreground">Del formulario de gastos personales que entrega el empleado. El anexo RDEP los pide por rubro.</p>
              <div className="grid grid-cols-2 gap-3">
                {GASTOS_RUBROS.map(([k, label]) => (
                  <Field key={k} label={label}>
                    <Input
                      inputMode="decimal"
                      value={ficha.gastosDetalle?.[k] ? String(ficha.gastosDetalle[k]) : ''}
                      onChange={(e) =>
                        setFicha({ ...ficha, gastosDetalle: { ...(ficha.gastosDetalle ?? GASTOS_VACIOS), [k]: Number(e.target.value.replace(',', '.')) || 0 } })
                      }
                    />
                  </Field>
                ))}
              </div>
              <label className="flex items-center gap-3 text-sm">
                <Switch checked={ficha.activo} onCheckedChange={(v) => setFicha({ ...ficha, activo: v })} /> Activo
              </label>
              <p className="text-xs text-muted-foreground">Sin cuenta bancaria en la ficha: el pago se registra desde aquí contra caja o bancos y no guardamos números de cuenta.</p>
              <Button className="w-full" disabled={ocupado} onClick={() => void guardarFicha()}>
                Guardar ficha
              </Button>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={!!pago} onOpenChange={(o) => !o && setPago(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Registrar pago ·{' '}
              {pago?.concepto === 'netos' ? 'sueldos netos' : pago?.concepto === 'iess' ? 'planilla del IESS' : pago?.concepto === 'decimoTercero' ? 'décimo tercero' : 'décimo cuarto'}
            </DialogTitle>
          </DialogHeader>
          {pago && data ? (
            <div className="space-y-3">
              <p className="text-sm">
                Monto:{' '}
                <b>
                  {money(
                    pago.concepto === 'netos'
                      ? t!.neto
                      : pago.concepto === 'iess'
                        ? t!.iessPorPagar
                        : data.pendientes.filter((p) => pago.empleadoIds?.includes(p.id)).reduce((s, p) => s + p[pago.concepto as 'decimoTercero'], 0)
                  )}
                </b>
              </p>
              <Field label="Fecha de pago">
                <Input type="date" value={pago.fecha} onChange={(e) => setPago({ ...pago, fecha: e.target.value })} />
              </Field>
              <Field label="Pagar desde">
                <select className="h-9 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={pago.cuentaId} onChange={(e) => setPago({ ...pago, cuentaId: e.target.value })}>
                  {data.cuentasPago.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              {!data.cuentasPago.length ? <p className="text-sm text-red-700">No hay cuentas de caja o bancos en el plan de cuentas.</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPago(null)}>
              Cancelar
            </Button>
            <Button disabled={ocupado || !pago?.cuentaId} onClick={() => void pagar()}>
              Registrar pago
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmar} onOpenChange={(o) => !o && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmar === 'aprobar' ? `¿Aprobar el rol de ${data?.label}?` : `¿Anular la aprobación del rol de ${data?.label}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar === 'aprobar'
                ? `Se registra el asiento con fecha del último día de ${data?.label} por ${money(t?.costoEmpresa ?? 0)} y el rol queda fijo aunque cambien las fichas.`
                : 'Se registra un asiento contrario con la misma fecha y el rol vuelve a borrador. Nada se borra.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const accion = confirmar;
                setConfirmar(null);
                void enviar('/api/nomina', accion === 'aprobar' ? 'POST' : 'DELETE', { periodo }, accion === 'aprobar' ? 'Rol aprobado' : 'Aprobación anulada');
              }}
            >
              {confirmar === 'aprobar' ? 'Aprobar y contabilizar' : 'Anular aprobación'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
