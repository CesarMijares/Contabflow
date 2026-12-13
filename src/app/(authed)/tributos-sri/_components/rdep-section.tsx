'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, FileCode, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import type { RdepEmployee } from '@/lib/f103-rdep';

/** Anexo RDEP y Formulario 107 (ítem 44, prototipo p44). */

type Payload = {
  year: number;
  tablaAnio: number;
  empleados: RdepEmployee[];
  totals: Record<string, number>;
  mesesAprobados: number;
  empresa: { nombre: string; ruc: string };
  novenoDigito: number | null;
  xml: { esquema: string; listo: boolean; errores: string[]; avisos: string[] };
};

const money = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function RdepSection() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const actual = Number(new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 4));
  const mes = Number(new Date(Date.now() - 5 * 3600_000).toISOString().slice(5, 7));
  const [year, setYear] = useState(mes <= 2 ? actual - 1 : actual);
  const [data, setData] = useState<Payload | null>(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    setCargando(true);
    try {
      const res = await fetch(`/api/tributos-sri/rdep?companyId=${encodeURIComponent(companyId)}&year=${year}`, {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo calcular el RDEP.');
      setData(body);
    } catch (error: any) {
      setData(null);
      toast({ variant: 'destructive', title: 'Anexo RDEP', description: error?.message });
    } finally {
      setCargando(false);
    }
  }, [user, companyId, year, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const excel = async () => {
    if (!data) return;
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet(`RDEP ${data.year}`);
    s.addRow([`Anexo RDEP ${data.year} · ${data.empresa.nombre} · RUC ${data.empresa.ruc}`]).font = { bold: true };
    s.addRow(['Para tipear en el programa RDEP del SRI. Revisa los meses sin rol antes de presentar.']);
    s.addRow([]);
    s.addRow(['Cédula', 'Apellidos y nombres', 'Meses', 'Sueldos', 'Sobresueldos y bonos', 'Décimo tercero', 'Décimo cuarto', 'Fondos de reserva', 'Aporte personal IESS', 'Base imponible', 'Impuesto causado', 'Rebaja gastos personales', 'Cargas', 'Impuesto retenido']).font = { bold: true };
    data.empleados.forEach((e) =>
      s.addRow([e.cedula, e.nombre, e.meses, e.sueldos, e.sobresueldos, e.decimoTercero, e.decimoCuarto, e.fondosReserva, e.aportePersonal, e.baseImponible, e.impuestoCausado, e.rebaja, e.cargas, e.retenido])
    );
    s.getColumn(1).width = 14;
    s.getColumn(2).width = 34;
    for (let c = 4; c <= 14; c++) if (c !== 13) s.getColumn(c).numFmt = '#,##0.00';
    await downloadWorkbook(wb, `rdep-${data.year}.xlsx`);
  };

  const descargarXml = async () => {
    if (!user || !data) return;
    try {
      const res = await fetch(`/api/tributos-sri/rdep?companyId=${encodeURIComponent(companyId)}&year=${data.year}&formato=xml`, {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error([body.error, ...(body.errores ?? [])].filter(Boolean).join(' '));
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `RDEP_${data.empresa.ruc}_${data.year}.xml`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'XML del RDEP', description: error?.message });
    }
  };

  const formulario107 = async (empleados: RdepEmployee[], nombre: string) => {
    if (!data || !empleados.length) return;
    const { f107Pdf } = await import('@/lib/f107-pdf');
    const bytes = await f107Pdf({ empresa: data.empresa.nombre, ruc: data.empresa.ruc, year: data.year, empleados });
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const faltan = data?.empleados.filter((e) => e.mesesFaltantes.length) ?? [];
  const noCuadran = data?.empleados.filter((e) => !e.cuadra) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-xs text-muted-foreground">
          <span className="mb-1 block">Ejercicio</span>
          <select className="h-9 rounded-md border bg-background px-3 text-sm text-foreground" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[actual, actual - 1, actual - 2].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        {data ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void descargarXml()} disabled={!data.xml?.listo}>
              <FileCode className="mr-2 h-4 w-4" /> XML para el SRI
            </Button>
            <Button variant="outline" onClick={excel} disabled={!data.empleados.length}>
              <Download className="mr-2 h-4 w-4" /> Excel para el programa RDEP
            </Button>
            <Button variant="outline" onClick={() => void formulario107(data.empleados, `formularios-107-${data.year}.pdf`)} disabled={!data.empleados.length}>
              <FileText className="mr-2 h-4 w-4" /> 107 de todos (PDF)
            </Button>
          </div>
        ) : null}
      </div>

      {cargando && !data ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}
      {data ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className={`rounded-lg border px-3 py-2 text-sm ${data.mesesAprobados === 12 ? 'border-green-200 bg-green-50 text-green-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              <b className="block text-[11px] uppercase tracking-wide">Roles</b>
              {data.mesesAprobados} de 12 meses aprobados
            </div>
            <div className={`rounded-lg border px-3 py-2 text-sm ${data.xml?.listo ? 'border-green-200 bg-green-50 text-green-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              <b className="block text-[11px] uppercase tracking-wide">XML ({data.xml?.esquema})</b>
              {data.xml?.listo ? 'Listo para cargar en SRI en línea › Anexos' : `Falta corregir ${data.xml?.errores.length ?? 0} dato(s)`}
            </div>
            <div className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
              <b className="block text-[11px] uppercase tracking-wide">Presentación</b>
              Enero–febrero de {data.year + 1} según el noveno dígito{data.novenoDigito !== null ? ` (${data.novenoDigito})` : ''}: confirma la fecha en el calendario del SRI
            </div>
          </div>

          {data.xml?.errores.length ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              <b>Para generar el XML falta:</b>
              <ul className="mt-1 list-disc pl-5">
                {data.xml.errores.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {data.xml?.avisos.length ? (
            <details className="rounded-lg border p-3 text-sm">
              <summary className="cursor-pointer font-semibold">Revisa antes de presentar ({data.xml.avisos.length})</summary>
              <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                {data.xml.avisos.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {faltan.length ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Meses trabajados sin rol aprobado: {faltan.map((e) => `${e.nombre} (${e.mesesFaltantes.join(', ')})`).join('; ')}. El anexo solo suma lo aprobado en Nómina.
            </div>
          ) : null}
          {noCuadran.length ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              No cuadra lo retenido con el impuesto del año: {noCuadran.map((e) => `${e.nombre} (diferencia ${money(e.diferencia)})`).join('; ')}. Si falta aprobar diciembre, su
              retención ajusta la diferencia; si no, revisa con tu contador antes de presentar.
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="p-2">Empleado</th>
                  <th className="p-2 text-right">Sueldos</th>
                  <th className="p-2 text-right">Sobresueldos y bonos</th>
                  <th className="p-2 text-right">13.º</th>
                  <th className="p-2 text-right">14.º</th>
                  <th className="p-2 text-right">F. reserva</th>
                  <th className="p-2 text-right">Aporte IESS</th>
                  <th className="p-2 text-right">Base imponible</th>
                  <th className="p-2 text-right">Impuesto causado</th>
                  <th className="p-2 text-right">Rebaja GP</th>
                  <th className="p-2 text-right">Retenido</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {data.empleados.map((e) => (
                  <tr key={e.employeeId} className="border-b">
                    <td className="p-2">
                      <b>{e.nombre}</b>
                      <div className="text-xs text-muted-foreground">
                        {e.cedula} · {e.meses} {e.meses === 1 ? 'mes' : 'meses'}
                      </div>
                    </td>
                    <td className="p-2 text-right tabular-nums">{money(e.sueldos)}</td>
                    <td className="p-2 text-right tabular-nums">{e.sobresueldos ? money(e.sobresueldos) : '—'}</td>
                    <td className="p-2 text-right tabular-nums">{money(e.decimoTercero)}</td>
                    <td className="p-2 text-right tabular-nums">{money(e.decimoCuarto)}</td>
                    <td className="p-2 text-right tabular-nums">{e.fondosReserva ? money(e.fondosReserva) : '—'}</td>
                    <td className="p-2 text-right tabular-nums">{money(e.aportePersonal)}</td>
                    <td className="p-2 text-right tabular-nums">{money(e.baseImponible)}</td>
                    <td className="p-2 text-right tabular-nums">{money(e.impuestoCausado)}</td>
                    <td className="p-2 text-right tabular-nums">{e.rebaja ? money(e.rebaja) : '—'}</td>
                    <td className="p-2 text-right font-semibold tabular-nums">{money(e.retenido)}</td>
                    <td className="p-2 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {e.cuadra ? <Badge className="bg-green-100 text-green-800 hover:bg-green-100">cuadra</Badge> : <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">revisar</Badge>}
                        <Button size="sm" variant="ghost" onClick={() => void formulario107([e], `formulario-107-${data.year}-${e.cedula}.pdf`)} aria-label={`Formulario 107 de ${e.nombre}`}>
                          107
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-muted/40 font-bold">
                  <td className="p-2">Total</td>
                  {['sueldos', 'sobresueldos', 'decimoTercero', 'decimoCuarto', 'fondosReserva', 'aportePersonal', 'baseImponible', 'impuestoCausado', 'rebaja', 'retenido'].map((k) => (
                    <td key={k} className="p-2 text-right tabular-nums">
                      {money(data.totals[k])}
                    </td>
                  ))}
                  <td />
                </tr>
              </tfoot>
            </table>
            {!data.empleados.length ? <p className="py-6 text-center text-sm text-muted-foreground">No hay empleados ni roles aprobados en {data.year}.</p> : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Sale de los roles aprobados en Nómina (tabla de IR {data.tablaAnio}). Los décimos acumulados cuentan en el año en que se pagan. «Cuadra» = lo retenido en los roles es
            igual al impuesto del año menos la rebaja por gastos personales.
          </p>
        </>
      ) : null}
    </div>
  );
}
