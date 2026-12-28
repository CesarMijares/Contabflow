'use client';

import { SearchableSelect } from '@/components/ui/searchable-select';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, Loader2, Printer, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { ADJUSTMENT_REASONS, kardexCsv, type KardexMovement, type ValuationRow } from '@/lib/kardex';

/** Kardex de inventario por promedio ponderado (ítem 59, prototipo p59 aprobado). */

type Tab = 'kardex' | 'valuacion' | 'ajuste' | 'activar';
type Cuenta = { id: string; code: string; name: string } | null;
type Config = { activo: boolean; fechaCorte: string | null; permitirStockNegativo?: boolean };
type Producto = { id: string; codigo_principal?: string; codigo_barras?: string; nombre: string; cantidad?: number; costo_promedio?: number; unidad_medida?: string };
type Movimientos = { config: Config; producto: ValuationRow; unidad: string; costoVentas: number; saldoAnterior: KardexMovement['saldo'] | null; movimientos: (KardexMovement & { id: string })[] };
type Valuacion = {
  config: Config;
  cuenta: Cuenta;
  cuentasInventario?: { id: string; code: string; name: string }[];
  filas: ValuationRow[];
  cuadre: { kardex: number; contable: number; diferencia: number; cuadra: boolean };
  asientosExternos: { id: string; fecha: string; descripcion: string; importe: number }[];
  conteos: { conExistencia: number; bajoMinimo: number; agotados: number; negativos: number };
};
type Activacion = { config: Config; hoy: string; cuenta: Cuenta; inventarioContable: number; filas: { productoId: string; codigo: string; nombre: string; cantidad: number; costo: number | null; origen: string }[] };
type Ajuste = { numero: string; fecha: string; productoNombre: string; tipo: 'entrada' | 'salida'; motivo: string; cantidad: number; total: number };

const m2 = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const m4 = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const q = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { maximumFractionDigits: 4 });
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fecha = (d?: string | null) => (d ? `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '—');
const ESTADO: Record<ValuationRow['estado'], { label: string; cls: string }> = {
  normal: { label: 'Normal', cls: 'bg-green-100 text-green-800' },
  bajo_minimo: { label: 'Bajo mínimo', cls: 'bg-amber-100 text-amber-800' },
  agotado: { label: 'Agotado', cls: 'bg-red-100 text-red-800' },
  negativo: { label: 'Negativo', cls: 'bg-red-100 text-red-800' },
};

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'warn' }) {
  return (
    <div className="rounded-xl border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold ${tone === 'warn' ? 'text-amber-700' : ''}`}>{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Aviso({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'ok'; children: React.ReactNode }) {
  const cls = tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-900' : tone === 'ok' ? 'border-green-200 bg-green-50 text-green-900' : 'border-blue-200 bg-blue-50 text-blue-900';
  return <div className={`mt-3 rounded-lg border p-3 text-sm ${cls}`}>{children}</div>;
}

function KardexPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId;
  const { toast } = useToast();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'kardex');
  const [config, setConfig] = useState<Config | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [productoId, setProductoId] = useState('');
  const [mes, setMes] = useState(hoyEcuador().slice(0, 7));
  const [kardex, setKardex] = useState<Movimientos | null>(null);
  const [valuacion, setValuacion] = useState<Valuacion | null>(null);
  const [activacion, setActivacion] = useState<Activacion | null>(null);
  const [costos, setCostos] = useState<Record<string, string>>({});
  const [ajustarDiferencia, setAjustarDiferencia] = useState(true);
  const [ajustes, setAjustes] = useState<Ajuste[]>([]);
  const [cuentas, setCuentas] = useState<Record<string, Cuenta>>({});
  const [form, setForm] = useState({ productoId: '', tipo: 'salida' as 'entrada' | 'salida', motivo: ADJUSTMENT_REASONS.salida[0] as string, cantidad: '', costo: '', fecha: hoyEcuador(), detalle: '' });
  const [cargando, setCargando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const auth = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);
  const get = useCallback(
    async (query: string) => {
      const res = await fetch(`/api/inventario/kardex?companyId=${encodeURIComponent(companyId!)}&${query}`, { headers: await auth() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar.');
      return body;
    },
    [auth, companyId]
  );

  // Productos para los selectores y estado del Kardex.
  useEffect(() => {
    if (!user || !companyId) return;
    void (async () => {
      try {
        const res = await fetch(`/api/inventario/list?companyId=${encodeURIComponent(companyId)}`, { headers: await auth() });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'No se pudo cargar el inventario.');
        const lista = ((body.productos ?? []) as Producto[]).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        setProductos(lista);
        setConfig({ activo: body.kardexActivo === true, fechaCorte: null });
        if (lista[0]) {
          setProductoId((p) => p || lista[0].id);
          setForm((f) => ({ ...f, productoId: f.productoId || lista[0].id }));
        }
        if (body.kardexActivo !== true) setTab('activar');
      } catch (error: any) {
        toast({ variant: 'destructive', title: 'Kardex', description: error?.message });
      }
    })();
  }, [user, companyId, auth, toast]);

  const cargar = useCallback(async () => {
    if (!user || !companyId || !config) return;
    setCargando(true);
    try {
      if (tab === 'kardex' && productoId && config.activo) {
        const [y, m] = mes.split('-').map(Number);
        const fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
        setKardex(await get(`vista=movimientos&productoId=${encodeURIComponent(productoId)}&desde=${mes}-01&hasta=${fin}`));
      }
      if (tab === 'valuacion' && config.activo) setValuacion(await get('vista=valuacion'));
      if (tab === 'ajuste' && config.activo) {
        const r = await get('vista=ajustes');
        setAjustes(r.ajustes ?? []);
        setCuentas(r.cuentas ?? {});
      }
      if (tab === 'activar' && !config.activo) setActivacion(await get('vista=activacion'));
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Kardex', description: error?.message });
    } finally {
      setCargando(false);
    }
  }, [user, companyId, config, tab, productoId, mes, get, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/inventario/kardex', { method: 'POST', headers: await auth(), body: JSON.stringify({ companyId, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo completar.');
    return data;
  };

  const activar = async () => {
    setEnviando(true);
    try {
      const r = await post({ accion: 'activar', ajustarDiferencia, costos: Object.fromEntries(Object.entries(costos).map(([k, v]) => [k, Number(v.replace(',', '.'))])) });
      toast({ title: 'Kardex activo', description: `Saldo inicial de $${m2(r.saldoInicial)} en ${r.productos} productos.` });
      setConfig({ activo: true, fechaCorte: r.fechaCorte });
      setTab('valuacion');
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se activó', description: error?.message });
    } finally {
      setEnviando(false);
    }
  };

  const registrarAjuste = async () => {
    setEnviando(true);
    try {
      const r = await post({ accion: 'ajuste', ...form, cantidad: Number(form.cantidad.replace(',', '.')), costo: form.costo ? Number(form.costo.replace(',', '.')) : undefined });
      toast({ title: `Ajuste ${r.numero} registrado`, description: `$${m2(r.total)} · existencia ${q(r.existencia)}.` });
      setForm((f) => ({ ...f, cantidad: '', costo: '', detalle: '' }));
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se registró', description: error?.message });
    } finally {
      setEnviando(false);
    }
  };

  // H-09: si la empresa tiene varias cuentas de inventario, se elige con cuál cuadra el Kardex (y a cuál cargan las compras).
  const cambiarCuenta = async (cuentaId: string) => {
    if (!cuentaId || cuentaId === valuacion?.cuenta?.id) return;
    setEnviando(true);
    try {
      const r = await post({ accion: 'cuenta-inventario', cuentaId });
      toast({ title: 'Cuenta de inventario actualizada', description: `${r.cuenta.code} ${r.cuenta.name}. Las próximas compras y el costo de ventas usan esta cuenta.` });
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se cambió la cuenta', description: error?.message });
    } finally {
      setEnviando(false);
    }
  };

  const exportar = () => {
    if (!kardex) return;
    const blob = new Blob([`﻿${kardexCsv(kardex.movimientos)}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kardex-${kardex.producto.codigo || kardex.producto.productoId}-${mes}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const elegido = productos.find((p) => p.id === form.productoId);
  const costoAjuste = form.tipo === 'salida' || !form.costo ? Number(elegido?.costo_promedio) || 0 : Number(form.costo.replace(',', '.')) || 0;
  const valorAjuste = Math.round((Number(form.cantidad.replace(',', '.')) || 0) * costoAjuste * 100) / 100;
  const contra = form.tipo === 'salida' ? (form.motivo === 'Consumo interno' ? cuentas.consumo : cuentas.merma) : cuentas.sobrante;
  const contraNombre = contra ? `${contra.code} ${contra.name}` : form.tipo === 'salida' ? (form.motivo === 'Consumo interno' ? 'Consumo interno de inventario (se crea)' : 'Pérdida por merma de inventario (se crea)') : 'Sobrante de inventario (se crea)';

  const totalActivacion = useMemo(() => {
    if (!activacion) return 0;
    return Math.round(
      activacion.filas.reduce((s, f) => {
        const c = costos[f.productoId] ? Number(costos[f.productoId].replace(',', '.')) : f.costo ?? 0;
        return s + Math.round(f.cantidad * (c || 0) * 100) / 100;
      }, 0) * 100
    ) / 100;
  }, [activacion, costos]);
  const difActivacion = activacion ? Math.round((activacion.inventarioContable - totalActivacion) * 100) / 100 : 0;
  const faltanCostos = activacion ? activacion.filas.filter((f) => f.cantidad > 0 && !(costos[f.productoId] ? Number(costos[f.productoId].replace(',', '.')) > 0 : (f.costo ?? 0) > 0)).length : 0;

  const TABS: { id: Tab; label: string; hidden?: boolean }[] = [
    { id: 'kardex', label: 'Kardex por producto' },
    { id: 'valuacion', label: 'Valuación y cuadre' },
    { id: 'ajuste', label: 'Ajuste de inventario' },
    { id: 'activar', label: 'Activar Kardex', hidden: config?.activo },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6 print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <Link href="/inventario" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Inventario
          </Link>
          <h1 className="text-2xl font-bold">Inventario · Kardex</h1>
          <p className="text-sm text-muted-foreground">Método promedio ponderado{config?.activo ? '' : ' · todavía no está activo'}</p>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={config?.permitirStockNegativo === true}
              onChange={async (e) => {
                const permitir = e.target.checked;
                try {
                  await post({ accion: 'stock-negativo', permitir });
                  setConfig((c) => (c ? { ...c, permitirStockNegativo: permitir } : c));
                  toast({ title: permitir ? 'Stock negativo permitido' : 'Stock negativo bloqueado', description: permitir ? 'Las ventas sin existencia entran y el producto queda en negativo hasta corregirlo.' : 'Ninguna venta entra sin existencia suficiente.' });
                } catch (error: any) {
                  toast({ variant: 'destructive', title: 'Kardex', description: error.message });
                }
              }}
            />
            Permitir vender sin stock (stock negativo)
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {config?.activo && (
            <Button variant="outline" size="sm" onClick={() => setTab('ajuste')}>
              + Ajuste de inventario
            </Button>
          )}
          {tab === 'kardex' && kardex && (
            <>
              <Button variant="outline" size="sm" onClick={exportar}>
                <Download className="mr-2 h-4 w-4" /> Exportar Excel
              </Button>
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="mr-2 h-4 w-4" /> PDF
              </Button>
            </>
          )}
          <Button variant="outline" size="sm" onClick={() => void cargar()} disabled={cargando}>
            {cargando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Actualizar
          </Button>
        </div>
      </div>

      <div className="flex gap-1 border-b print:hidden">
        {TABS.filter((t) => !t.hidden).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-4 py-2 text-sm font-semibold ${tab === t.id ? 'border-blue-600 text-blue-600' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {config && !config.activo && tab !== 'activar' && (
        <Aviso tone="warn">
          El Kardex todavía no está activo en esta empresa.{' '}
          <button type="button" className="font-semibold underline" onClick={() => setTab('activar')}>
            Actívalo
          </button>{' '}
          para registrar el costo de cada salida.
        </Aviso>
      )}

      {tab === 'kardex' && config?.activo && (
        <section className="rounded-2xl border bg-card p-5">
          <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
            <div className="w-full sm:w-80">
              <SearchableSelect
                ariaLabel="Producto"
                searchPlaceholder="Código o nombre…"
                value={productoId}
                onValueChange={setProductoId}
                items={productos.map((p) => ({ value: p.id, label: `${p.codigo_principal ? `${p.codigo_principal} · ` : ''}${p.nombre}`, keywords: `${p.codigo_principal ?? ''} ${p.nombre} ${p.codigo_barras ?? ''}` }))}
              />
            </div>
            <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" />
          </div>
          {kardex && (
            <>
              <p className="mb-3 hidden text-sm font-semibold print:block">
                Kardex de {kardex.producto.nombre} · {mes}
              </p>
              <div className="mb-4 grid gap-3 md:grid-cols-4">
                <Kpi label="Existencia" value={q(kardex.producto.cantidad)} hint={kardex.unidad} tone={kardex.producto.cantidad < 0 ? 'warn' : undefined} />
                <Kpi label="Costo promedio" value={`$${m4(kardex.producto.costo)}`} hint="se recalcula con cada entrada" />
                <Kpi label="Valor del inventario" value={`$${m2(kardex.producto.valor)}`} hint="existencia × costo promedio" />
                <Kpi label="Costo de ventas del mes" value={`$${m2(kardex.costoVentas)}`} hint="salidas por venta, menos devoluciones" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 text-[10.5px] uppercase text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left" rowSpan={2}>Fecha</th>
                      <th className="p-2 text-left" rowSpan={2}>Documento</th>
                      <th className="p-2 text-left" rowSpan={2}>Detalle</th>
                      <th className="border-l p-2 text-center" colSpan={3}>Entradas</th>
                      <th className="border-l p-2 text-center" colSpan={3}>Salidas</th>
                      <th className="border-l p-2 text-center" colSpan={3}>Saldo</th>
                    </tr>
                    <tr>
                      {['Cant.', 'C. unit.', 'Total', 'Cant.', 'C. unit.', 'Total', 'Cant.', 'C. prom.', 'Total'].map((h, i) => (
                        <th key={i} className={`p-2 text-right ${i % 3 === 0 ? 'border-l' : ''}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {kardex.saldoAnterior && (
                      <tr className="border-b text-muted-foreground">
                        <td className="p-2" colSpan={9}>Saldo anterior</td>
                        <td className="border-l p-2 text-right">{q(kardex.saldoAnterior.cantidad)}</td>
                        <td className="p-2 text-right">{m4(kardex.saldoAnterior.costo)}</td>
                        <td className="p-2 text-right">{m2(kardex.saldoAnterior.valor)}</td>
                      </tr>
                    )}
                    {kardex.movimientos.length === 0 && (
                      <tr>
                        <td colSpan={12} className="p-4 text-center text-muted-foreground">Sin movimientos en este mes.</td>
                      </tr>
                    )}
                    {kardex.movimientos.map((m) => (
                      <tr key={m.id} className="border-b border-slate-100">
                        <td className="whitespace-nowrap p-2">{fecha(m.fecha)}</td>
                        <td className="p-2 font-mono text-[11px] text-muted-foreground">{m.documento}</td>
                        <td className="p-2">{m.detalle}</td>
                        <td className="border-l p-2 text-right text-green-700">{m.entrada ? q(m.entrada.cantidad) : ''}</td>
                        <td className="p-2 text-right text-green-700">{m.entrada ? m4(m.entrada.costo) : ''}</td>
                        <td className="p-2 text-right text-green-700">{m.entrada ? m2(m.entrada.total) : ''}</td>
                        <td className="border-l p-2 text-right text-red-700">{m.salida ? q(m.salida.cantidad) : ''}</td>
                        <td className="p-2 text-right text-red-700">{m.salida ? m4(m.salida.costo) : ''}</td>
                        <td className="p-2 text-right text-red-700">{m.salida ? m2(m.salida.total) : ''}</td>
                        <td className="border-l p-2 text-right font-bold">{q(m.saldo.cantidad)}</td>
                        <td className="p-2 text-right font-bold">{m4(m.saldo.costo)}</td>
                        <td className="p-2 text-right font-bold">{m2(m.saldo.valor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Aviso>
                Las salidas salen al costo promedio del momento. Una devolución por nota de crédito vuelve al <b>mismo costo con que salió</b>. El costo unitario se guarda con 4 decimales y los totales con 2, para que el saldo cuadre con la contabilidad.
              </Aviso>
            </>
          )}
        </section>
      )}

      {tab === 'valuacion' && config?.activo && valuacion && (
        <section className="rounded-2xl border bg-card p-5">
          <div className="mb-4 grid gap-3 md:grid-cols-4">
            <Kpi label="Valor según Kardex" value={`$${m2(valuacion.cuadre.kardex)}`} hint={`${valuacion.conteos.conExistencia} productos con existencia`} />
            <Kpi label={`Cuenta ${valuacion.cuenta ? `${valuacion.cuenta.name} (${valuacion.cuenta.code})` : 'Inventario'}`} value={`$${m2(valuacion.cuadre.contable)}`} hint="saldo contable a hoy" />
            <Kpi label="Diferencia" value={`$${m2(valuacion.cuadre.diferencia)}`} hint={valuacion.cuadre.cuadra ? 'cuadra con la contabilidad' : 'revisa los asientos de abajo'} tone={valuacion.cuadre.cuadra ? undefined : 'warn'} />
            <Kpi label="Bajo mínimo" value={String(valuacion.conteos.bajoMinimo)} hint={`${valuacion.conteos.agotados} agotados · ${valuacion.conteos.negativos} negativos`} />
          </div>
          {(valuacion.cuentasInventario?.length ?? 0) > 1 && (
            <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
              <label htmlFor="cuenta-inventario" className="text-muted-foreground">
                Cuenta de inventario del Kardex y las compras:
              </label>
              <select
                id="cuenta-inventario"
                className="h-9 rounded-md border bg-background px-2"
                value={valuacion.cuenta?.id ?? ''}
                disabled={enviando}
                onChange={(e) => void cambiarCuenta(e.target.value)}
              >
                {valuacion.cuentasInventario!.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} {c.name}
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted-foreground">Los asientos ya registrados no se mueven; si hace falta, reclasifícalos con un asiento manual.</span>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-slate-50 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="p-2 text-left">Código</th>
                  <th className="p-2 text-left">Producto</th>
                  <th className="p-2 text-right">Existencia</th>
                  <th className="p-2 text-right">Costo prom.</th>
                  <th className="p-2 text-right">Valor</th>
                  <th className="p-2 text-left">Estado</th>
                </tr>
              </thead>
              <tbody>
                {valuacion.filas.map((f) => (
                  <tr key={f.productoId} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50" onClick={() => { setProductoId(f.productoId); setTab('kardex'); }}>
                    <td className="p-2 font-mono text-xs text-muted-foreground">{f.codigo}</td>
                    <td className="p-2">{f.nombre}</td>
                    <td className="p-2 text-right">{q(f.cantidad)}</td>
                    <td className="p-2 text-right">{f.cantidad ? m4(f.costo) : '—'}</td>
                    <td className="p-2 text-right">{m2(f.valor)}</td>
                    <td className="p-2">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${ESTADO[f.estado].cls}`}>
                        {ESTADO[f.estado].label}
                        {f.estado === 'bajo_minimo' && f.minimo !== null ? ` (${q(f.minimo)})` : ''}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!valuacion.cuadre.cuadra && (
            <Aviso tone="warn">
              <b>Diferencia de ${m2(valuacion.cuadre.diferencia)} con la contabilidad.</b>{' '}
              {valuacion.asientosExternos.length
                ? `Viene de ${valuacion.asientosExternos.length} asiento(s) que mueven la cuenta Inventario sin pasar por el Kardex: ${valuacion.asientosExternos.slice(0, 5).map((a) => `${a.descripcion || a.id} (${fecha(a.fecha)}, ${m2(a.importe)})`).join('; ')}. Revísalos o regístralos como ajuste de inventario.`
                : 'No hay asientos manuales después de la activación: revisa movimientos anteriores a la fecha de corte.'}
            </Aviso>
          )}
          {valuacion.conteos.negativos > 0 && (
            <Aviso tone="warn">
              <b>Hay productos con existencia negativa.</b> Una factura autorizada por el SRI salió sin existencia (el SRI ya la autorizó y no se puede frenar). Salió al último costo promedio; registra la compra que falta o un ajuste por conteo.
            </Aviso>
          )}
          {valuacion.cuadre.cuadra && <Aviso tone="ok">El valor del Kardex coincide con la cuenta Inventario.</Aviso>}
        </section>
      )}

      {tab === 'ajuste' && config?.activo && (
        <section className="grid gap-6 rounded-2xl border bg-card p-5 lg:grid-cols-2">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold">Nuevo ajuste de inventario</h2>
            <label className="block text-xs font-semibold text-slate-600">
              Producto
              <SearchableSelect
                ariaLabel="Producto"
                triggerClassName="mt-1"
                searchPlaceholder="Código o nombre…"
                value={form.productoId}
                onValueChange={(id) => setForm({ ...form, productoId: id })}
                items={productos.map((p) => ({
                  value: p.id,
                  label: `${p.codigo_principal ? `${p.codigo_principal} · ` : ''}${p.nombre}`,
                  keywords: `${p.codigo_principal ?? ''} ${p.nombre} ${p.codigo_barras ?? ''}`,
                  description: `Existencia ${q(Number(p.cantidad) || 0)}`,
                }))}
              />
            </label>
            <div className="flex overflow-hidden rounded-lg border">
              {(['salida', 'entrada'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setForm({ ...form, tipo: t, motivo: ADJUSTMENT_REASONS[t][0], costo: '' })}
                  className={`flex-1 py-2 text-sm font-semibold ${form.tipo === t ? 'bg-slate-900 text-white' : 'bg-white'}`}
                >
                  {t === 'salida' ? 'Salida (baja)' : 'Entrada (alta)'}
                </button>
              ))}
            </div>
            <label className="block text-xs font-semibold text-slate-600">
              Motivo
              <select value={form.motivo} onChange={(e) => setForm({ ...form, motivo: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal">
                {ADJUSTMENT_REASONS[form.tipo].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-slate-600">
                Cantidad
                <input value={form.cantidad} onChange={(e) => setForm({ ...form, cantidad: e.target.value })} inputMode="decimal" className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Costo unitario
                <input
                  value={form.tipo === 'salida' ? m4(Number(elegido?.costo_promedio) || 0) : form.costo}
                  onChange={(e) => setForm({ ...form, costo: e.target.value })}
                  disabled={form.tipo === 'salida'}
                  placeholder={m4(Number(elegido?.costo_promedio) || 0)}
                  inputMode="decimal"
                  className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal disabled:bg-slate-100"
                />
                <span className="mt-1 block font-mono text-[11px] font-normal text-muted-foreground">
                  {form.tipo === 'salida' ? 'las salidas usan el costo promedio' : 'vacío = costo promedio actual'}
                </span>
              </label>
            </div>
            <label className="block text-xs font-semibold text-slate-600">
              Fecha
              <input type="date" value={form.fecha} max={hoyEcuador()} onChange={(e) => setForm({ ...form, fecha: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Detalle {form.motivo === 'Otro' && <span className="text-red-600">*</span>}
              <input value={form.detalle} onChange={(e) => setForm({ ...form, detalle: e.target.value })} maxLength={200} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal" />
            </label>
            <p className="text-xs text-muted-foreground">Contrapartida: {contraNombre}</p>
            <Button onClick={() => void registrarAjuste()} disabled={enviando || !form.productoId || !(Number(form.cantidad.replace(',', '.')) > 0)}>
              {enviando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Registrar ajuste
            </Button>
          </div>
          <div>
            <h2 className="mb-2 text-sm font-semibold">Vista previa</h2>
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-slate-50 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="p-2 text-left">Cuenta</th>
                  <th className="p-2 text-right">Debe</th>
                  <th className="p-2 text-right">Haber</th>
                </tr>
              </thead>
              <tbody>
                {(form.tipo === 'salida'
                  ? [[contraNombre, valorAjuste, 0], ['Inventario', 0, valorAjuste]]
                  : [['Inventario', valorAjuste, 0], [contraNombre, 0, valorAjuste]]
                ).map(([c, d, h], i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="p-2">{c}</td>
                    <td className="p-2 text-right">{d ? m2(Number(d)) : ''}</td>
                    <td className="p-2 text-right">{h ? m2(Number(h)) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {elegido && (
              <Aviso>
                Existencia: {q(Number(elegido.cantidad) || 0)} →{' '}
                <b>{q((Number(elegido.cantidad) || 0) + (form.tipo === 'salida' ? -1 : 1) * (Number(form.cantidad.replace(',', '.')) || 0))}</b>.
              </Aviso>
            )}
            <Aviso tone="warn">
              La cantidad ya <b>no se edita en la ficha del producto</b>: cada cambio deja su movimiento, su motivo y su asiento.
            </Aviso>
            <h2 className="mb-2 mt-5 text-sm font-semibold">Ajustes recientes</h2>
            {ajustes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todavía no hay ajustes.</p>
            ) : (
              <table className="w-full text-sm tabular-nums">
                <thead className="bg-slate-50 text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">N.º</th>
                    <th className="p-2 text-left">Fecha</th>
                    <th className="p-2 text-left">Producto</th>
                    <th className="p-2 text-left">Motivo</th>
                    <th className="p-2 text-right">Cant.</th>
                    <th className="p-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {ajustes.map((a) => (
                    <tr key={a.numero} className="border-b border-slate-100">
                      <td className="p-2 font-mono text-xs">{a.numero}</td>
                      <td className="p-2">{fecha(a.fecha)}</td>
                      <td className="p-2">{a.productoNombre}</td>
                      <td className="p-2">{a.motivo}</td>
                      <td className={`p-2 text-right ${a.tipo === 'salida' ? 'text-red-700' : 'text-green-700'}`}>{a.tipo === 'salida' ? '-' : '+'}{q(a.cantidad)}</td>
                      <td className="p-2 text-right">{m2(a.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {tab === 'activar' && config && !config.activo && activacion && (
        <section className="rounded-2xl border bg-card p-5">
          <Aviso>
            Se crea un <b>saldo inicial</b> por producto con la existencia actual y fecha de corte <b>hoy ({fecha(activacion.hoy)})</b>. Desde ese momento cada factura autorizada, nota de venta y nota de crédito registra su costo de ventas, y la existencia solo cambia con compras, ventas y ajustes.
          </Aviso>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-slate-50 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="p-2 text-left">Código</th>
                  <th className="p-2 text-left">Producto</th>
                  <th className="p-2 text-right">Existencia</th>
                  <th className="p-2 text-right">Costo inicial</th>
                  <th className="p-2 text-left">De dónde sale el costo</th>
                  <th className="p-2 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {activacion.filas.map((f) => {
                  const escrito = costos[f.productoId];
                  const c = escrito ? Number(escrito.replace(',', '.')) : f.costo ?? 0;
                  return (
                    <tr key={f.productoId} className="border-b border-slate-100">
                      <td className="p-2 font-mono text-xs text-muted-foreground">{f.codigo}</td>
                      <td className="p-2">{f.nombre}</td>
                      <td className={`p-2 text-right ${f.cantidad < 0 ? 'font-bold text-red-700' : ''}`}>{q(f.cantidad)}</td>
                      <td className="p-2 text-right">
                        <input
                          value={escrito ?? (f.costo ? m4(f.costo) : '')}
                          onChange={(e) => setCostos({ ...costos, [f.productoId]: e.target.value })}
                          placeholder="0,0000"
                          inputMode="decimal"
                          className="w-28 rounded-md border px-2 py-1 text-right"
                        />
                      </td>
                      <td className="p-2">
                        {f.costo || escrito ? (
                          <span className="font-mono text-xs text-muted-foreground">{escrito ? 'Escrito por ti' : f.origen}</span>
                        ) : f.cantidad > 0 ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">{f.origen}</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Sin existencia</span>
                        )}
                      </td>
                      <td className="p-2 text-right">{m2(Math.round(f.cantidad * (c || 0) * 100) / 100)}</td>
                    </tr>
                  );
                })}
                <tr className="border-t-2 font-extrabold">
                  <td className="p-2" colSpan={5}>Total del saldo inicial ({activacion.filas.filter((f) => f.cantidad > 0).length} productos con existencia)</td>
                  <td className="p-2 text-right">{m2(totalActivacion)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-5 grid gap-6 lg:grid-cols-2">
            <div>
              <h2 className="mb-2 text-sm font-semibold">Cuadre con la contabilidad</h2>
              <table className="w-full text-sm tabular-nums">
                <tbody>
                  <tr className="border-b">
                    <td className="p-2">Valor del saldo inicial (Kardex)</td>
                    <td className="p-2 text-right">{m2(totalActivacion)}</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Cuenta {activacion.cuenta ? `${activacion.cuenta.name} (${activacion.cuenta.code})` : 'Inventario (no existe todavía)'} a hoy</td>
                    <td className="p-2 text-right">{m2(activacion.inventarioContable)}</td>
                  </tr>
                  <tr className="font-extrabold">
                    <td className="p-2">Diferencia</td>
                    <td className="p-2 text-right">{m2(difActivacion)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div>
              <h2 className="mb-2 text-sm font-semibold">Asiento de ajuste por la diferencia (opcional)</h2>
              {Math.abs(difActivacion) < 0.01 ? (
                <p className="text-sm text-muted-foreground">No hay diferencia: no hace falta ajuste.</p>
              ) : (
                <>
                  <table className="w-full text-sm tabular-nums">
                    <tbody>
                      <tr className="border-b">
                        <td className="p-2">{difActivacion > 0 ? 'Costo de ventas' : 'Inventario'}</td>
                        <td className="p-2 text-right">{m2(Math.abs(difActivacion))}</td>
                        <td className="p-2" />
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">{difActivacion > 0 ? 'Inventario' : 'Costo de ventas'}</td>
                        <td className="p-2" />
                        <td className="p-2 text-right">{m2(Math.abs(difActivacion))}</td>
                      </tr>
                    </tbody>
                  </table>
                  <label className="mt-3 flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={ajustarDiferencia} onChange={(e) => setAjustarDiferencia(e.target.checked)} />
                    Registrar este asiento al activar
                  </label>
                  <Aviso tone="warn">
                    La diferencia suele ser el costo de lo que ya se vendió y nunca se descargó de Inventario. Tu contador decide: registrar el ajuste contra Costo de ventas, o dejar la cuenta como está y revisar.
                  </Aviso>
                </>
              )}
            </div>
          </div>
          {faltanCostos > 0 && <Aviso tone="warn">Falta el costo inicial de {faltanCostos} producto(s) con existencia.</Aviso>}
          <div className="mt-4">
            <Button onClick={() => void activar()} disabled={enviando || faltanCostos > 0 || activacion.filas.some((f) => f.cantidad < 0)}>
              {enviando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Activar Kardex
            </Button>
            {activacion.filas.some((f) => f.cantidad < 0) && <p className="mt-2 text-sm text-red-700">Corrige primero los productos con existencia negativa.</p>}
          </div>
        </section>
      )}
    </div>
  );
}

export default function KardexRoute() {
  return (
    <Suspense fallback={null}>
      <KardexPage />
    </Suspense>
  );
}
