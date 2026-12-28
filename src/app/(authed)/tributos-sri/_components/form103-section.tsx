'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import type { F103Row } from '@/lib/f103-rdep';
import { buildDimmXml } from '@/lib/dimm-xml';

/** Formulario 103 mensual (ítem 44, prototipo p44). */

type Cuenta = { id: string; code: string; name: string };
type Payload = {
  periodo: string;
  ruc: string;
  empresa: string;
  vence: string | null;
  rows: F103Row[];
  totals: { base: number; retenido: number; retencionesCompras: number; dependencia: number };
  avisos: string[];
  cuadre: { saldoPorEnterar: number; retenidoMes: number; cuadra: boolean };
  declaracion: {
    estado: 'por_declarar' | 'declarado';
    numeroFormulario: string | null;
    fechaDeclaracion: string | null;
    pago: { entryId: string; fecha: string; monto: number; anulado?: boolean } | null;
    totales: { retenido: number } | null;
  };
  cuentasPago: Cuenta[];
  sugeridas?: Record<string, string>;
};

const money = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const mesAnterior = () => {
  const d = new Date(Date.now() - 5 * 3600_000);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

export function Form103Section() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const [periodo, setPeriodo] = useState(mesAnterior());
  const [data, setData] = useState<Payload | null>(null);
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [dialogo, setDialogo] = useState<'declarar' | 'pagar' | null>(null);
  const [form, setForm] = useState({ numero: '', fecha: hoy(), cuentaId: '' });

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    setCargando(true);
    try {
      const res = await fetch(`/api/tributos-sri/f103?companyId=${encodeURIComponent(companyId)}&periodo=${periodo}`, { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo calcular el 103.');
      setData(body);
    } catch (error: any) {
      setData(null);
      toast({ variant: 'destructive', title: 'Formulario 103', description: error?.message });
    } finally {
      setCargando(false);
    }
  }, [user, companyId, periodo, headers, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const accion = async (accion: string, extra: Record<string, unknown>, ok: string) => {
    setOcupado(true);
    try {
      const res = await fetch('/api/tributos-sri/f103', { method: 'POST', headers: await headers(), body: JSON.stringify({ companyId, periodo, accion, ...extra }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se completó.');
      toast({ title: ok, description: body.entryId ? `Asiento ${body.entryId}.` : body.reversalId ? `Asiento ${body.reversalId}.` : undefined });
      setDialogo(null);
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
    } finally {
      setOcupado(false);
    }
  };

  const excel = async () => {
    if (!data) return;
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet(`103 ${data.periodo}`);
    s.addRow([`Formulario 103 · ${data.periodo} · ${data.empresa} · RUC ${data.ruc}`]).font = { bold: true };
    s.addRow([]);
    s.addRow(['Código', 'Casillero base', 'Casillero retenido', 'Concepto', 'Base imponible', 'Valor retenido', 'Origen']).font = { bold: true };
    data.rows.forEach((r) => s.addRow([r.codigo, r.casilleroBase ?? '', r.casilleroRetenido ?? '', r.concepto, r.base, r.retenido, r.origen]));
    s.addRow(['Total', '', '', '', data.totals.base, data.totals.retenido]).font = { bold: true };
    s.getColumn(4).width = 52;
    [5, 6].forEach((c) => (s.getColumn(c).numFmt = '#,##0.00'));
    await downloadWorkbook(wb, `formulario-103-${data.periodo}.xlsx`);
  };

  const pdf = async () => {
    if (!data) return;
    const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const page = doc.addPage([842, 595]);
    const safe = (s: string) => s.replace(/[^\x20-\x7E -ÿ–—·]/g, '?');
    const t = (s: string, x: number, y: number, f = font, size = 9, right = false) =>
      page.drawText(safe(s), { x: right ? x - f.widthOfTextAtSize(safe(s), size) : x, y, size, font: f, color: rgb(0.06, 0.09, 0.16) });
    let y = 545;
    t(`Formulario 103 · Retenciones en la fuente · ${data.periodo}`, 36, y, bold, 14);
    y -= 16;
    t(`${data.empresa} · RUC ${data.ruc}${data.vence ? ` · vence ${data.vence}` : ''}`, 36, y);
    y -= 26;
    t('Código', 36, y, bold);
    t('Cas. base', 90, y, bold);
    t('Cas. ret.', 150, y, bold);
    t('Concepto', 210, y, bold);
    t('Base imponible', 700, y, bold, 9, true);
    t('Retenido', 806, y, bold, 9, true);
    y -= 16;
    for (const r of data.rows) {
      t(r.codigo, 36, y);
      t(r.casilleroBase ?? '—', 90, y);
      t(r.casilleroRetenido ?? '—', 150, y);
      t(r.concepto.slice(0, 80), 210, y);
      t(money(r.base), 700, y, font, 9, true);
      t(r.retenido ? money(r.retenido) : '—', 806, y, font, 9, true);
      y -= 15;
    }
    t('Total', 210, y, bold);
    t(money(data.totals.base), 700, y, bold, 9, true);
    t(money(data.totals.retenido), 806, y, bold, 9, true);
    const bytes = await doc.save();
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `formulario-103-${data.periodo}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const d = data?.declaracion;
  const pagoVigente = d?.pago && !d.pago.anulado ? d.pago : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-xs text-muted-foreground">
          <span className="mb-1 block">Período</span>
          <Input type="month" className="h-9 w-44" value={periodo} onChange={(e) => e.target.value && setPeriodo(e.target.value)} />
        </label>
        {data ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={excel}>
              <Download className="mr-2 h-4 w-4" /> Excel
            </Button>
            <Button variant="outline" onClick={pdf}>
              <FileText className="mr-2 h-4 w-4" /> PDF
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const casilleros: Record<string, Record<string, number>> = { retenciones: {} };
                for (const r of data.rows) {
                  if (r.casilleroBase) casilleros.retenciones[`cas${r.casilleroBase}`] = (casilleros.retenciones[`cas${r.casilleroBase}`] || 0) + r.base;
                  if (r.casilleroRetenido) casilleros.retenciones[`cas${r.casilleroRetenido}`] = (casilleros.retenciones[`cas${r.casilleroRetenido}`] || 0) + r.retenido;
                }
                const [anio, mes] = periodo.split('-').map(Number);
                const xml = buildDimmXml({ formulario: '103', ruc: data.ruc, razonSocial: data.empresa, anio, mes, casilleros });
                const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = `formulario-103-${periodo}.xml`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              <Download className="mr-2 h-4 w-4" /> XML casilleros para SRI en Línea
            </Button>
            {d?.estado === 'declarado' ? (
              <>
                {pagoVigente ? (
                  <Button variant="outline" disabled={ocupado} onClick={() => void accion('anular-pago', {}, 'Pago anulado')}>
                    Anular pago
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" disabled={ocupado} onClick={() => void accion('reabrir', {}, 'Formulario reabierto')}>
                      Reabrir
                    </Button>
                    <Button
                      disabled={ocupado || !(d.totales?.retenido ?? 0)}
                      onClick={() => {
                        setForm({ numero: '', fecha: hoy(), cuentaId: data.sugeridas?.sri || data.cuentasPago[0]?.id || '' });
                        setDialogo('pagar');
                      }}
                    >
                      Registrar pago al SRI
                    </Button>
                  </>
                )}
              </>
            ) : (
              <Button
                className="bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                disabled={ocupado}
                onClick={() => {
                  setForm({ numero: '', fecha: hoy(), cuentaId: '' });
                  setDialogo('declarar');
                }}
              >
                Marcar como declarado
              </Button>
            )}
          </div>
        ) : null}
      </div>

      {cargando && !data ? <p className="text-sm text-muted-foreground">Calculando…</p> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border p-4">
              <div className="text-xs text-muted-foreground">Base de operaciones</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums">{money(data.totals.base)}</div>
              <div className="text-xs text-muted-foreground">compras + relación de dependencia</div>
            </div>
            <div className="rounded-xl border p-4">
              <div className="text-xs text-muted-foreground">Total retenido a pagar</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums">{money(data.totals.retenido)}</div>
              <div className="text-xs text-muted-foreground">{data.vence ? `vence el ${data.vence}` : 'revisa tu noveno dígito'}</div>
            </div>
            <div className="rounded-xl border p-4">
              <div className="text-xs text-muted-foreground">Cuadre con contabilidad</div>
              <div className={`mt-1 text-2xl font-extrabold tabular-nums ${data.cuadre.cuadra ? 'text-green-600' : 'text-amber-600'}`}>
                {data.cuadre.cuadra ? '✓ ' : '≠ '}
                {money(data.cuadre.saldoPorEnterar)}
              </div>
              <div className="text-xs text-muted-foreground">saldo de «retenciones por enterar» al cierre del mes</div>
            </div>
            <div className="rounded-xl border p-4">
              <div className="text-xs text-muted-foreground">Estado</div>
              <div className="mt-1 text-lg font-bold">{d?.estado === 'declarado' ? (pagoVigente ? 'Declarado y pagado' : 'Declarado') : 'Por declarar'}</div>
              <div className="text-xs text-muted-foreground">
                {d?.numeroFormulario ? `formulario ${d.numeroFormulario} · ${d.fechaDeclaracion}` : 'después: número de formulario y pago'}
                {pagoVigente ? ` · pago ${pagoVigente.entryId}` : ''}
              </div>
            </div>
          </div>

          {!data.cuadre.cuadra ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              El saldo contable de retenciones por enterar ({money(data.cuadre.saldoPorEnterar)}) no coincide con lo retenido en el mes ({money(data.cuadre.retenidoMes)}). Suele ser un 103
              anterior sin pago registrado o una retención hecha fuera de ContabFlow.
            </div>
          ) : null}
          {data.avisos.map((a) => (
            <div key={a} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {a}
            </div>
          ))}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="p-2">Casillero base</th>
                  <th className="p-2">Casillero retenido</th>
                  <th className="p-2">Concepto</th>
                  <th className="p-2 text-right">Base imponible</th>
                  <th className="p-2 text-right">Valor retenido</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.codigo} className="border-b">
                    <td className="p-2 font-mono text-xs">{r.casilleroBase ?? '—'}</td>
                    <td className="p-2 font-mono text-xs">{r.casilleroRetenido ?? '—'}</td>
                    <td className="p-2">
                      {r.concepto} <Badge variant="outline">{r.codigo}</Badge>
                      <div className="text-xs text-muted-foreground">
                        {r.origen} · {r.documentos} {r.documentos === 1 ? 'documento' : 'documentos'}
                        {!r.casilleroBase ? ' · ubica la línea por concepto en el formulario' : ''}
                      </div>
                    </td>
                    <td className="p-2 text-right tabular-nums">{money(r.base)}</td>
                    <td className="p-2 text-right tabular-nums">{r.retenido ? money(r.retenido) : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-muted/40 font-bold">
                  <td />
                  <td />
                  <td className="p-2">Total</td>
                  <td className="p-2 text-right tabular-nums">{money(data.totals.base)}</td>
                  <td className="p-2 text-right tabular-nums">{money(data.totals.retenido)}</td>
                </tr>
              </tfoot>
            </table>
            {!data.rows.length ? <p className="py-6 text-center text-sm text-muted-foreground">Sin retenciones ni compras en el período.</p> : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Salen de los comprobantes de retención autorizados agrupados por el mes del pago o crédito en cuenta de la compra (art. 50 LRTI), del rol de nómina aprobado
            y de las compras sin retención con causal verificada de no sujeción (332); las demás quedan en aviso para revisión. Casilleros según la guía oficial del
            Formulario 103.
          </p>
        </>
      ) : null}

      <Dialog open={!!dialogo} onOpenChange={(o) => !o && setDialogo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialogo === 'declarar' ? `Marcar el 103 de ${periodo} como declarado` : `Registrar el pago del 103 de ${periodo}`}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {dialogo === 'declarar' ? (
              <>
                <p className="text-sm text-muted-foreground">Primero presenta el formulario en SRI en línea con estos valores; luego anota aquí el número que te dio el SRI.</p>
                <label className="block text-xs text-muted-foreground">
                  <span className="mb-1 block">Número de formulario (serial)</span>
                  <Input inputMode="numeric" value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} />
                </label>
              </>
            ) : (
              <>
                <p className="text-sm">
                  Monto: <b>{money(d?.totales?.retenido ?? 0)}</b> (lo declarado). Debe «retenciones por enterar» · Haber caja o bancos.
                </p>
                <label className="block text-xs text-muted-foreground">
                  <span className="mb-1 block">Pagar desde</span>
                  <select className="h-9 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={form.cuentaId} onChange={(e) => setForm({ ...form, cuentaId: e.target.value })}>
                    {data?.cuentasPago.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label className="block text-xs text-muted-foreground">
              <span className="mb-1 block">Fecha</span>
              <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogo(null)}>
              Cancelar
            </Button>
            <Button
              disabled={ocupado}
              onClick={() =>
                void (dialogo === 'declarar'
                  ? accion('declarar', { numeroFormulario: form.numero, fecha: form.fecha }, '103 marcado como declarado')
                  : accion('pagar', { fecha: form.fecha, cuentaId: form.cuentaId }, 'Pago registrado'))
              }
            >
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
