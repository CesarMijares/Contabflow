'use client';

import { SearchableSelect } from '@/components/ui/searchable-select';
import { ScanStatus, type EstadoLectura } from '@/components/scan-status';
import { useBarcodeScanner } from '@/hooks/use-barcode-scanner';
import { interpretarLectura } from '@/lib/barcode';
import { Input } from '@/components/ui/input';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Inbox, RefreshCw, Upload } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { extractAccessKeys, suggestProduct, type ReceivedLine } from '@/lib/received-docs';

/** Comprobantes recibidos del SRI (ítem 45, prototipo p45 aprobado). */

type Item = {
  claveAcceso: string;
  estado: string;
  origen: string;
  tipo: string;
  tipoNombre: string;
  rucEmisor: string;
  razonSocial: string;
  numero: string;
  fechaEmision: string;
  subtotal: number;
  iva: number;
  total: number;
  motivo: string | null;
  compraId: string | null;
  lines?: ReceivedLine[];
  proveedorExistente: { id: string; nombre: string } | null;
};
type Producto = { id: string; codigo: string; nombre: string; precioVenta: number };
type Cuenta = { id: string; code: string; name: string };
type Pref = { tipoCompra: 'mercaderia' | 'gasto'; expenseAccountId?: string; centroCostoId?: string };
type Payload = { items: Item[]; productos: Producto[]; cuentasGasto: Cuenta[]; cuentasActivo: (Cuenta & { vidaAnios: number })[]; preferencias: Record<string, Pref> };
type Eleccion = { tipoCompra: 'mercaderia' | 'gasto' | 'activo'; expenseAccountId: string; assetAccountId?: string; vidaAnios?: string; productos?: (string | null | undefined)[] };

const money = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ESTADOS: Record<string, { label: string; cls: string }> = {
  nuevo: { label: 'Descargado', cls: 'bg-green-100 text-green-800' },
  revisar: { label: 'Revisar', cls: 'bg-amber-100 text-amber-800' },
  registrada: { label: 'Ya en Compras', cls: 'bg-slate-100 text-slate-700' },
  importado: { label: 'Importado', cls: 'bg-blue-100 text-blue-800' },
  importando: { label: 'Importando…', cls: 'bg-blue-100 text-blue-800' },
  error: { label: 'Error SRI', cls: 'bg-red-100 text-red-800' },
  otro_ruc: { label: 'No es para tu RUC', cls: 'bg-slate-100 text-slate-700' },
  no_soportado: { label: 'Fuera de esta versión', cls: 'bg-slate-100 text-slate-700' },
  ignorado: { label: 'Ignorado', cls: 'bg-slate-100 text-slate-500' },
};
const FILTROS: [string, string, (i: Item) => boolean][] = [
  ['todas', 'Todas', () => true],
  ['nuevas', 'Nuevas', (i) => i.estado === 'nuevo'],
  ['revisar', 'Revisar', (i) => i.estado === 'revisar'],
  ['registradas', 'Ya en Compras', (i) => i.estado === 'registrada' || i.estado === 'importado'],
  ['errores', 'Errores', (i) => i.estado === 'error'],
  ['otros', 'Otros', (i) => ['otro_ruc', 'no_soportado', 'ignorado'].includes(i.estado)],
];
const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

export default function ComprobantesRecibidosPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [clave, setClave] = useState('');
  const [lectura, setLectura] = useState<EstadoLectura>(null);
  const [filtro, setFiltro] = useState('todas');
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [elecciones, setElecciones] = useState<Record<string, Eleccion>>({});
  const [progreso, setProgreso] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<Item | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    try {
      const res = await fetch(`/api/compras/recibidos?companyId=${encodeURIComponent(companyId)}`, { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar la bandeja.');
      setData(body);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Comprobantes recibidos', description: error?.message });
    }
  }, [user, companyId, headers, toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const eleccion = useCallback(
    (i: Item): Eleccion => {
      if (elecciones[i.claveAcceso]) return elecciones[i.claveAcceso];
      const pref = data?.preferencias[i.rucEmisor];
      return { tipoCompra: pref?.tipoCompra ?? 'mercaderia', expenseAccountId: pref?.expenseAccountId ?? '' };
    },
    [elecciones, data]
  );
  const setEleccion = (clave: string, e: Partial<Eleccion>, item: Item) => setElecciones((all) => ({ ...all, [clave]: { ...eleccion(item), ...e } }));

  const procesar = async (claves: string[], xmls: string[]) => {
    let hechas = 0;
    const total = claves.length + xmls.length;
    const lotes = Math.max(Math.ceil(claves.length / 25), Math.ceil(xmls.length / 25));
    const cl = chunk(claves, 25);
    const xl = chunk(xmls, 25);
    try {
      for (let i = 0; i < lotes; i++) {
        setProgreso(`Consultando al SRI… ${hechas} de ${total}`);
        const res = await fetch('/api/compras/recibidos', { method: 'POST', headers: await headers(), body: JSON.stringify({ companyId, claves: cl[i] ?? [], xmls: xl[i] ?? [] }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'No se pudieron procesar.');
        hechas += (cl[i]?.length ?? 0) + (xl[i]?.length ?? 0);
        if (body.erroresArchivo?.length) toast({ variant: 'destructive', title: 'Algunos XML no se leyeron', description: body.erroresArchivo.slice(0, 3).join(' · ') });
      }
      toast({ title: 'Comprobantes procesados', description: `${total} revisados.` });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se completó', description: error?.message });
    } finally {
      setProgreso(null);
      await cargar();
    }
  };

  // Desde Compras o el Punto de venta llega en la dirección; se consulta al pulsar «Consultar».
  useEffect(() => {
    const recibida = new URLSearchParams(window.location.search).get('clave') ?? '';
    if (/^\d{49}$/.test(recibida)) setClave(recibida);
  }, []);

  // Clave leída con el lector o escrita a mano (O-28).
  const leerClave = async (raw: string) => {
    const lectura = interpretarLectura(raw);
    if (lectura.tipo !== 'factura') {
      setLectura({ tono: 'error', texto: lectura.tipo === 'error' ? lectura.mensaje : 'Ese código es de un producto. Pasa el lector por la clave de acceso de la factura.' });
      return;
    }
    setClave('');
    const { ruc, numero } = { ruc: lectura.clave.slice(10, 23), numero: `${lectura.clave.slice(24, 27)}-${lectura.clave.slice(27, 30)}-${lectura.clave.slice(30, 39)}` };
    setLectura({ tono: 'ok', texto: `Leída la ${numero} del RUC ${ruc}. El resultado aparece en la lista.` });
    await procesar([lectura.clave], []);
  };
  useBarcodeScanner((codigo) => void leerClave(codigo), Boolean(data) && !progreso);

  const leerArchivos = async (files: FileList | null) => {
    if (!files?.length) return;
    const textos: string[] = [];
    for (const f of Array.from(files)) {
      if (f.size > 20 * 1024 * 1024) {
        toast({ variant: 'destructive', title: 'Archivo muy grande', description: `${f.name} supera 20 MB.` });
        continue;
      }
      if (/\.zip$/i.test(f.name)) {
        const { unzipSync, strFromU8 } = await import('fflate');
        const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
        for (const [name, bytes] of Object.entries(files)) if (/\.(xml|txt|csv)$/i.test(name)) textos.push(strFromU8(bytes));
      } else {
        textos.push(await f.text());
      }
    }
    const xmls = textos.filter((t) => /<(factura|autorizacion)[\s>]/i.test(t));
    const claves = [...new Set(textos.filter((t) => !xmls.includes(t)).flatMap((t) => extractAccessKeys(t)))];
    if (!claves.length && !xmls.length) {
      toast({ variant: 'destructive', title: 'No encontré comprobantes', description: 'El archivo no tiene claves de acceso válidas ni XML de facturas.' });
      return;
    }
    await procesar(claves, xmls);
    if (fileRef.current) fileRef.current.value = '';
  };

  const importar = async () => {
    if (!data) return;
    const items = data.items.filter((i) => seleccion.has(i.claveAcceso) && i.estado === 'nuevo');
    let ok = 0;
    const fallas: string[] = [];
    for (const [n, i] of items.entries()) {
      setProgreso(`Importando ${n + 1} de ${items.length}…`);
      const e = eleccion(i);
      if (e.tipoCompra === 'gasto' && !e.expenseAccountId) {
        fallas.push(`${i.numero}: elige la cuenta de gasto`);
        continue;
      }
      if (e.tipoCompra === 'activo' && !(e.assetAccountId && Number(e.vidaAnios) > 0)) {
        fallas.push(`${i.numero}: elige la cuenta del activo y su vida útil`);
        continue;
      }
      const res = await fetch('/api/compras/recibidos/importar', {
        method: 'POST',
        headers: await headers(),
        body: JSON.stringify({ companyId, claveAcceso: i.claveAcceso, tipoCompra: e.tipoCompra, expenseAccountId: e.expenseAccountId, ...(e.tipoCompra === 'activo' ? { assetAccountId: e.assetAccountId, vidaUtilMeses: Math.round(Number(e.vidaAnios) * 12) } : {}), ...(e.productos ? { productos: e.productos } : {}) }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) ok += 1;
      else fallas.push(`${i.numero}: ${body.error || 'error'}`);
    }
    setProgreso(null);
    setSeleccion(new Set());
    toast({
      variant: fallas.length ? 'destructive' : 'default',
      title: `${ok} compra(s) importada(s)`,
      description: fallas.length ? fallas.slice(0, 4).join(' · ') : 'Quedan en Compras y en Cuentas por pagar.',
    });
    await cargar();
  };

  const ignorar = async (i: Item, valor: boolean) => {
    const res = await fetch('/api/compras/recibidos', { method: 'PATCH', headers: await headers(), body: JSON.stringify({ companyId, claveAcceso: i.claveAcceso, ignorar: valor }) });
    if (!res.ok) toast({ variant: 'destructive', title: 'No se completó', description: (await res.json().catch(() => ({}))).error });
    await cargar();
  };

  const items = data?.items ?? [];
  const visibles = useMemo(() => items.filter(FILTROS.find((f) => f[0] === filtro)![2]), [items, filtro]);
  const cuenta = (pred: (i: Item) => boolean) => items.filter(pred).length;
  const errores = items.filter((i) => i.estado === 'error').map((i) => i.claveAcceso);
  const seleccionables = visibles.filter((i) => i.estado === 'nuevo');

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Comprobantes recibidos del SRI</h1>
            <p className="text-sm text-muted-foreground">Descarga masiva de las facturas que te emitieron · las importas como compras sin tipear</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!!progreso || !errores.length} onClick={() => void procesar(errores, [])}>
            <RefreshCw className="mr-2 h-4 w-4" /> Reintentar errores ({errores.length})
          </Button>
          <Button className="bg-[#1e61f0] hover:bg-[#1e61f0]/90" disabled={!!progreso || !seleccion.size} onClick={() => void importar()}>
            Importar {seleccion.size || ''} seleccionada{seleccion.size === 1 ? '' : 's'} como compras
          </Button>
        </div>
      </header>

      <main className="flex-1 space-y-4 overflow-auto p-4 sm:p-6">
        <Card>
          <CardContent className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/40 p-4">
              <div className="text-sm">
                <b>Sube el reporte de «Comprobantes electrónicos recibidos» de SRI en línea</b> (archivo .txt) o los XML que te llegaron por correo (.xml o .zip).
                <div className="mt-1 text-xs text-muted-foreground">
                  ContabFlow busca las claves de acceso de 49 dígitos, valida su dígito verificador y descarga cada XML autorizado directo del SRI.
                </div>
              </div>
              <input ref={fileRef} type="file" multiple accept=".txt,.csv,.xml,.zip" className="hidden" onChange={(e) => void leerArchivos(e.target.files)} />
              <Button variant="outline" disabled={!!progreso} onClick={() => fileRef.current?.click()}>
                <Upload className="mr-2 h-4 w-4" /> Elegir archivo
              </Button>
            </div>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void leerClave(clave);
              }}
            >
              <label className="min-w-0 flex-1 basis-80 text-sm font-medium">
                Clave de acceso
                <Input className="mt-1 font-mono" inputMode="numeric" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="Pasa el lector o escribe los 49 números" />
              </label>
              <Button type="submit" variant="outline" disabled={!!progreso || !data || !clave.trim()}>
                Consultar
              </Button>
            </form>
            <ScanStatus estado={lectura} ayuda="El lector también funciona sin hacer clic en el campo." />
            {progreso ? <p className="text-sm font-medium text-blue-800">{progreso}</p> : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['En la bandeja', items.length, 'comprobantes procesados'],
                ['Facturas nuevas', cuenta((i) => i.estado === 'nuevo'), 'listas para importar'],
                ['Ya registradas', cuenta((i) => i.estado === 'registrada' || i.estado === 'importado'), 'mismo proveedor y número, o misma clave'],
                ['Fuera de esta versión', cuenta((i) => i.estado === 'no_soportado'), 'notas de crédito, retenciones y otros'],
              ].map(([l, v, h]) => (
                <div key={String(l)} className="rounded-xl border p-4">
                  <div className="text-xs text-muted-foreground">{l}</div>
                  <div className="mt-1 text-2xl font-extrabold tabular-nums">{v}</div>
                  <div className="text-xs text-muted-foreground">{h}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {FILTROS.map(([key, label, pred]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFiltro(key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${filtro === key ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  {label} ({cuenta(pred)})
                </button>
              ))}
            </div>

            {visibles.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1050px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                      <th className="p-2">
                        <Checkbox
                          aria-label="Seleccionar todas las nuevas"
                          checked={seleccionables.length > 0 && seleccionables.every((i) => seleccion.has(i.claveAcceso))}
                          onCheckedChange={(v) => setSeleccion(new Set(v ? seleccionables.map((i) => i.claveAcceso) : []))}
                        />
                      </th>
                      <th className="p-2">Fecha</th>
                      <th className="p-2">Proveedor</th>
                      <th className="p-2">Número</th>
                      <th className="p-2 text-right">Subtotal</th>
                      <th className="p-2 text-right">IVA</th>
                      <th className="p-2 text-right">Total</th>
                      <th className="p-2">Se registra como</th>
                      <th className="p-2">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((i) => {
                      const e = eleccion(i);
                      const est = ESTADOS[i.estado] ?? { label: i.estado, cls: 'bg-slate-100' };
                      return (
                        <tr key={i.claveAcceso} className="border-b align-top">
                          <td className="p-2">
                            {i.estado === 'nuevo' ? (
                              <Checkbox
                                aria-label={`Seleccionar ${i.numero}`}
                                checked={seleccion.has(i.claveAcceso)}
                                onCheckedChange={(v) =>
                                  setSeleccion((s) => {
                                    const n = new Set(s);
                                    if (v) n.add(i.claveAcceso);
                                    else n.delete(i.claveAcceso);
                                    return n;
                                  })
                                }
                              />
                            ) : null}
                          </td>
                          <td className="p-2 whitespace-nowrap">{i.fechaEmision}</td>
                          <td className="p-2">
                            <button type="button" className="text-left font-semibold hover:underline" onClick={() => setDetalle(i)} disabled={!i.lines?.length}>
                              {i.razonSocial || i.tipoNombre}
                            </button>
                            {i.estado === 'nuevo' && !i.proveedorExistente ? <Badge className="ml-1 bg-blue-100 text-blue-800 hover:bg-blue-100">nuevo</Badge> : null}
                            <div className="font-mono text-xs text-muted-foreground">{i.rucEmisor}</div>
                          </td>
                          <td className="p-2 font-mono text-xs">{i.numero}</td>
                          <td className="p-2 text-right tabular-nums">{i.total ? money(i.subtotal) : '—'}</td>
                          <td className="p-2 text-right tabular-nums">{i.total ? money(i.iva) : '—'}</td>
                          <td className="p-2 text-right font-semibold tabular-nums">{i.total ? money(i.total) : '—'}</td>
                          <td className="p-2">
                            {i.estado === 'nuevo' ? (
                              <div className="flex flex-wrap gap-1">
                                <select
                                  aria-label={`Tipo de ${i.numero}`}
                                  className="h-8 rounded-md border bg-background px-2 text-xs"
                                  value={e.tipoCompra}
                                  onChange={(ev) => setEleccion(i.claveAcceso, { tipoCompra: ev.target.value as Eleccion['tipoCompra'] }, i)}
                                >
                                  <option value="mercaderia">Mercadería</option>
                                  <option value="gasto">Gasto o servicio</option>
                                  <option value="activo">Activo fijo</option>
                                </select>
                                {e.tipoCompra === 'gasto' ? (
                                  <SearchableSelect
                                    ariaLabel={`Cuenta de gasto de ${i.numero}`}
                                    triggerClassName="h-8 w-[220px] px-2 text-xs"
                                    placeholder="Cuenta de gasto…"
                                    searchPlaceholder="Código o nombre…"
                                    value={e.expenseAccountId}
                                    onValueChange={(id) => setEleccion(i.claveAcceso, { expenseAccountId: id }, i)}
                                    items={(data?.cuentasGasto ?? []).map((c) => ({ value: c.id, label: `${c.code} ${c.name}` }))}
                                  />
                                ) : e.tipoCompra === 'activo' ? (
                                  <>
                                    <SearchableSelect
                                      ariaLabel={`Cuenta del activo de ${i.numero}`}
                                      triggerClassName="h-8 w-[220px] px-2 text-xs"
                                      placeholder="Cuenta del activo…"
                                      searchPlaceholder="Código o nombre…"
                                      value={e.assetAccountId ?? ''}
                                      onValueChange={(id) =>
                                        setEleccion(i.claveAcceso, { assetAccountId: id, vidaAnios: String(data?.cuentasActivo.find((c) => c.id === id)?.vidaAnios ?? '') }, i)
                                      }
                                      items={(data?.cuentasActivo ?? []).map((c) => ({ value: c.id, label: `${c.code} ${c.name}` }))}
                                    />
                                    <label className="flex items-center gap-1 text-xs text-muted-foreground">
                                      Vida útil
                                      <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        className="h-8 w-14 rounded-md border bg-background px-2 text-xs text-foreground"
                                        value={e.vidaAnios ?? ''}
                                        onChange={(ev) => setEleccion(i.claveAcceso, { vidaAnios: ev.target.value }, i)}
                                      />
                                      años
                                    </label>
                                  </>
                                ) : (
                                  <span className="self-center text-xs text-muted-foreground">{i.lines?.length ?? 0} líneas</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">{i.motivo ?? (i.compraId ? `Compra ${i.compraId}` : '—')}</span>
                            )}
                          </td>
                          <td className="p-2">
                            <Badge className={est.cls}>{est.label}</Badge>
                            {['otro_ruc', 'no_soportado', 'error', 'revisar'].includes(i.estado) ? (
                              <button type="button" className="ml-2 text-xs text-muted-foreground underline" onClick={() => void ignorar(i, true)}>
                                ignorar
                              </button>
                            ) : i.estado === 'ignorado' ? (
                              <button type="button" className="ml-2 text-xs text-muted-foreground underline" onClick={() => void ignorar(i, false)}>
                                restaurar
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                <Inbox className="mx-auto mb-2 h-8 w-8" />
                {items.length ? 'Nada en este filtro.' : 'Sube el reporte de comprobantes recibidos para empezar.'}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              El tipo de registro se recuerda por proveedor. Forma de pago: crédito (queda en Cuentas por pagar). «Revisar» = el total trae ICE, propina u otros cargos, o no cuadra:
              regístrala a mano en Compras. Las retenciones que te hacen tus clientes se registran en Ventas → Cuentas por cobrar, en la factura. Las notas de crédito se listan, pero no se importan en esta versión.
            </p>
          </CardContent>
        </Card>
      </main>

      <Dialog open={!!detalle} onOpenChange={(o) => !o && setDetalle(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {detalle?.razonSocial} · {detalle?.numero}
            </DialogTitle>
          </DialogHeader>
          {detalle && data ? (
            <div className="space-y-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="p-2">Código</th>
                    <th className="p-2">Descripción</th>
                    <th className="p-2 text-right">Cant.</th>
                    <th className="p-2 text-right">Base</th>
                    <th className="p-2 text-right">IVA</th>
                    {detalle.estado === 'nuevo' && eleccion(detalle).tipoCompra === 'mercaderia' ? <th className="p-2">Producto en ContabFlow</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {detalle.lines?.map((l, idx) => {
                    const sug = suggestProduct({ codigo: l.codigo, descripcion: l.descripcion }, data.productos);
                    const elegido = eleccion(detalle).productos?.[idx];
                    const valor = elegido === undefined ? sug.productId ?? '' : elegido ?? '';
                    return (
                      <tr key={idx} className="border-b">
                        <td className="p-2 font-mono text-xs">{l.codigo}</td>
                        <td className="p-2">{l.descripcion}</td>
                        <td className="p-2 text-right tabular-nums">{l.cantidad}</td>
                        <td className="p-2 text-right tabular-nums">{money(l.subtotal)}</td>
                        <td className="p-2 text-right tabular-nums">{l.tarifaIva} %</td>
                        {detalle.estado === 'nuevo' && eleccion(detalle).tipoCompra === 'mercaderia' ? (
                          <td className="p-2">
                            <SearchableSelect
                              ariaLabel={`Producto para ${l.descripcion}`}
                              triggerClassName="h-8 px-2 text-xs"
                              searchPlaceholder="Código o nombre…"
                              value={valor}
                              onValueChange={(id) => {
                                const base = eleccion(detalle).productos ?? detalle.lines!.map(() => undefined);
                                const next = [...base];
                                next[idx] = id || null;
                                setEleccion(detalle.claveAcceso, { productos: next }, detalle);
                              }}
                              items={[{ value: '', label: 'Crear producto nuevo' }, ...data.productos.map((p) => ({ value: p.id, label: `${p.codigo} · ${p.nombre}` }))]}
                            />
                            {elegido === undefined && sug.por ? (
                              <span className={`text-[11px] ${sug.por === 'codigo' ? 'text-green-700' : 'text-amber-700'}`}>
                                {sug.por === 'codigo' ? 'mismo código' : 'por nombre · confirma'}
                              </span>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="text-sm">
                Subtotal <b>{money(detalle.subtotal)}</b> · IVA <b>{money(detalle.iva)}</b> · Total <b>{money(detalle.total)}</b>
              </p>
              <p className="text-xs text-muted-foreground">
                Un producto existente conserva su precio de venta; un producto nuevo se crea con precio de venta 0: ponlo en Inventario antes de venderlo. El XML autorizado queda
                guardado con la compra.
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setDetalle(null)}>Listo</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
