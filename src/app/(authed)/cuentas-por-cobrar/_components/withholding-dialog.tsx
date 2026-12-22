'use client';

import { SearchableSelect } from '@/components/ui/searchable-select';
import { useMemo, useRef, useState } from 'react';
import { Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { withheldValue, type ParsedWithholding } from '@/lib/received-withholding';
import { RETENCIONES_IVA, RETENCIONES_RENTA } from '@/lib/withholding';

type Linea = { id: number; impuesto: '1' | '2'; codigo: string; porcentaje: number; base: string; valor: number | null };
type Props = {
  companyId: string;
  invoice: { id: string; numero?: string | null; clienteNombre?: string; fechaEmision?: string; subtotal?: number; ivaTotal?: number };
  balance: number;
  accounts: Array<{ code: string; name: string; type: string }>;
  onClose: () => void;
  onSaved: () => void;
};

const money = (n: number) => new Intl.NumberFormat('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const sum = (ns: number[]) => ns.reduce((s, n) => s + Math.round(n * 100), 0) / 100;
const catalogo = (impuesto: '1' | '2') => (impuesto === '1' ? RETENCIONES_RENTA : RETENCIONES_IVA).filter((c) => c.porcentaje > 0);
const valorDe = (l: Linea) => l.valor ?? withheldValue(l.base, l.porcentaje);
const normal = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Retención que el cliente hizo sobre la factura (H-25): desde el XML o a mano. */
export function WithholdingDialog({ companyId, invoice, balance, accounts, onClose, onSaved }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(2);
  const [numero, setNumero] = useState('');
  const [fecha, setFecha] = useState(() => hoyEcuador());
  const [autorizacion, setAutorizacion] = useState('');
  const [lineas, setLineas] = useState<Linea[]>(() => [
    { id: 0, impuesto: '1', codigo: '', porcentaje: 0, base: String(invoice.subtotal || ''), valor: null },
    ...(Number(invoice.ivaTotal) > 0 ? [{ id: 1, impuesto: '2' as const, codigo: '', porcentaje: 0, base: String(invoice.ivaTotal), valor: null }] : []),
  ]);
  const [leido, setLeido] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const activas = lineas.filter((l) => l.porcentaje > 0);
  const renta = sum(activas.filter((l) => l.impuesto === '1').map(valorDe));
  const iva = sum(activas.filter((l) => l.impuesto === '2').map(valorDe));
  const total = sum([renta, iva]);
  const queda = sum([balance, -total]);

  const nombres = useMemo(() => {
    const cuenta = (test: (name: string) => boolean, def: string) => {
      const a = accounts.find((x) => x.type === 'ASSET' && test(normal(x.name)));
      return a ? `${a.code} ${a.name}` : def;
    };
    return {
      renta: cuenta((n) => n.includes('retencion') && !/\biva\b/.test(n) && /\b(ir|renta|fuente)\b/.test(n), 'Retenciones de renta que nos efectuaron'),
      iva: cuenta((n) => n.includes('retencion') && /\biva\b/.test(n), 'Retenciones de IVA que nos efectuaron'),
      cxc: cuenta((n) => n.includes('cuentas por cobrar') && !/anticipo|provision|incobrable|emplead/.test(n), 'Cuentas por cobrar'),
    };
  }, [accounts]);
  const asiento = [
    { cuenta: nombres.renta, debe: renta, haber: 0 },
    { cuenta: nombres.iva, debe: iva, haber: 0 },
    { cuenta: nombres.cxc, debe: 0, haber: total },
  ].filter((x) => x.debe > 0 || x.haber > 0);

  const cambiar = (id: number, patch: Partial<Linea>) => {
    setError('');
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, valor: null, ...patch } : l)));
  };

  const enviar = async (ruta: string, body: Record<string, unknown>) => {
    const token = await user?.getIdToken();
    const res = await fetch(ruta, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ companyId, facturaId: invoice.id, ...body }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error || 'No se pudo completar la operación.');
    return json;
  };

  const leerXml = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    setLeido('');
    try {
      const { retencion } = (await enviar('/api/accounts-receivable/withholding/xml', { xml: await file.text() })) as { retencion: ParsedWithholding };
      setNumero(retencion.numero);
      setFecha(retencion.fecha);
      setAutorizacion(retencion.autorizacion);
      setLineas(
        retencion.lines.map((l) => ({
          id: nextId.current++,
          impuesto: l.impuesto,
          codigo: l.codigo,
          porcentaje: l.porcentaje,
          base: String(l.baseImponible),
          valor: l.valorRetenido,
        }))
      );
      setLeido(`XML leído: ${retencion.razonSocial}, sobre esta factura.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el XML.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const guardar = async () => {
    if (!numero.trim()) return setError('Escribe el número de la retención o carga el XML.');
    if (!autorizacion.trim()) return setError('Escribe la autorización de la retención.');
    if (total <= 0) return setError('Elige el porcentaje de renta o de IVA que te retuvieron.');
    if (queda < 0) return setError('La retención supera el saldo de la factura.');
    setBusy(true);
    setError('');
    try {
      const r = await enviar('/api/accounts-receivable/withholding', {
        numero,
        fecha,
        autorizacion,
        lineas: activas.map((l) => ({ impuesto: l.impuesto, codigo: l.codigo, porcentaje: l.porcentaje, baseImponible: Number(l.base), valorRetenido: valorDe(l) })),
      });
      toast({ title: 'Retención registrada', description: `Se retuvo $${money(r.total)}. La factura queda debiendo $${money(r.saldoPendiente)}.` });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar la retención.');
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[calc(100vh-16px)] w-[calc(100vw-16px)] max-w-3xl overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>Registrar retención recibida</DialogTitle>
          <DialogDescription>
            Factura {invoice.numero || 'sin número'} · {invoice.clienteNombre || 'Cliente'} · saldo ${money(balance)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <input ref={fileRef} type="file" accept=".xml,text/xml,application/xml" className="hidden" aria-label="XML de la retención" onChange={(e) => void leerXml(e.target.files?.[0])} />
            <Button type="button" variant="outline" className="w-full border-dashed" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload className="mr-2 h-4 w-4" />
              Cargar el XML del cliente y llenar todo
            </Button>
            <p className="mt-1 min-h-5 text-sm text-green-700" aria-live="polite">{leido}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_170px]">
            <label className="text-sm">
              <span className="mb-1 block font-medium">Número de retención</span>
              <Input value={numero} onChange={(e) => { setNumero(e.target.value); setError(''); }} placeholder="001-001-000000001" />
            </label>
            <label className="text-sm">
              <span className="mb-1 block font-medium">Fecha</span>
              <Input type="date" value={fecha} min={invoice.fechaEmision || undefined} max={hoyEcuador()} onChange={(e) => { setFecha(e.target.value); setError(''); }} />
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="mb-1 block font-medium">Autorización</span>
              <Input value={autorizacion} onChange={(e) => { setAutorizacion(e.target.value); setError(''); }} placeholder="49 dígitos, o 10 si es preimpresa" />
            </label>
          </div>

          <div className="space-y-2">
            <div className="hidden grid-cols-[60px_130px_1fr_90px_36px] gap-2 text-xs text-muted-foreground sm:grid">
              <span /> <span>Base</span> <span>Porcentaje</span> <span className="text-right">Retenido</span> <span />
            </div>
            {lineas.map((l) => {
              const tipo = l.impuesto === '1' ? 'Renta' : 'IVA';
              const opciones = catalogo(l.impuesto);
              const clave = l.porcentaje > 0 ? `${l.codigo}|${l.porcentaje}` : '';
              const conocida = !clave || opciones.some((c) => `${c.codigo}|${c.porcentaje}` === clave);
              return (
                <div key={l.id} className="grid grid-cols-[60px_1fr_36px] items-center gap-2 sm:grid-cols-[60px_130px_1fr_90px_36px]">
                  <span className="text-sm font-medium">{tipo}</span>
                  <Input type="number" min="0" step="0.01" aria-label={`Base de ${tipo}`} className="col-span-2 min-w-0 sm:col-span-1" value={l.base} onChange={(e) => cambiar(l.id, { base: e.target.value })} />
                  <div className="col-span-3 min-w-0 sm:col-span-1">
                    <SearchableSelect
                      ariaLabel={`Porcentaje de ${tipo}`}
                      searchPlaceholder="Código, porcentaje o concepto…"
                      value={clave}
                      onValueChange={(v) => {
                        const [codigo, porcentaje] = v.split('|');
                        cambiar(l.id, { codigo: codigo || '', porcentaje: Number(porcentaje) || 0 });
                      }}
                      items={[
                        { value: '', label: 'Sin retención' },
                        ...(conocida ? [] : [{ value: clave, label: `${l.codigo} · ${l.porcentaje} %` }]),
                        ...opciones.map((c) => ({
                          value: `${c.codigo}|${c.porcentaje}`,
                          label: l.impuesto === '1' ? `${c.codigo} · ${String(c.porcentaje).replace('.', ',')} % · ${c.concepto}` : c.concepto,
                        })),
                      ]}
                    />
                  </div>
                  <span className="col-span-2 text-right text-sm font-medium tabular-nums sm:col-span-1">{money(l.porcentaje > 0 ? valorDe(l) : 0)}</span>
                  {lineas.length > 1 ? (
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`Quitar línea de ${tipo}`} onClick={() => setLineas((ls) => ls.filter((x) => x.id !== l.id))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : <span />}
                </div>
              );
            })}
            <div className="flex gap-2">
              {(['1', '2'] as const).map((impuesto) => (
                <Button key={impuesto} type="button" variant="ghost" size="sm" onClick={() => setLineas((ls) => [...ls, { id: nextId.current++, impuesto, codigo: '', porcentaje: 0, base: '', valor: null }])}>
                  <Plus className="mr-1 h-4 w-4" />
                  {impuesto === '1' ? 'Otra de renta' : 'Otra de IVA'}
                </Button>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900" aria-live="polite">
            Total retenido <b>${money(total)}</b> · la factura queda debiendo <b>${money(queda)}</b>
          </div>

          {asiento.length > 0 && (
            <table className="w-full text-sm">
              <thead className="bg-blue-50 text-blue-950">
                <tr>
                  <th className="p-2 text-left font-semibold">Asiento que se registrará</th>
                  <th className="p-2 text-right font-semibold">Debe</th>
                  <th className="p-2 text-right font-semibold">Haber</th>
                </tr>
              </thead>
              <tbody>
                {asiento.map((x) => (
                  <tr key={x.cuenta} className="border-b">
                    <td className="p-2">{x.cuenta}</td>
                    <td className="p-2 text-right tabular-nums">{x.debe ? money(x.debe) : '–'}</td>
                    <td className="p-2 text-right tabular-nums">{x.haber ? money(x.haber) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="min-h-5 text-sm text-destructive" role="alert">{error}</p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button onClick={() => void guardar()} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Registrar retención
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
