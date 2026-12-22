'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/hooks/use-toast';
import {
  findParty,
  openingDocKey,
  parsePastedDocs,
  reviewOpeningDocs,
  type OpeningDocInput,
  type OpeningParty,
  type OpeningSide,
} from '@/lib/opening-documents';

type Registrado = { id: string; tercero: string; terceroId: string; numero: string; fecha: string; vence: string; total: number; saldoPendiente: number; conPagos: boolean };
type Datos = { apertura: { fecha: string; saldo: number; cuenta: { code: string; name: string } | null } | null; documentos: Registrado[]; terceros: OpeningParty[] };

const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaCorta = (f: string) => f.split('-').reverse().join('/');
const VACIO: OpeningDocInput = { tercero: '', numero: '', fecha: '', vence: '', saldo: '' };
const MAX_POR_ENVIO = 100;
const TEXTO = {
  cxc: { boton: 'Por cobrar', titulo: 'Facturas que te deben', tercero: 'Cliente', crear: '/clientes', ver: '/cuentas-por-cobrar', verTexto: 'Ver Cuentas por cobrar' },
  cxp: { boton: 'Por pagar', titulo: 'Facturas que debes', tercero: 'Proveedor', crear: '/proveedores', ver: '/cuentas-por-pagar', verTexto: 'Ver Cuentas por pagar' },
} as const;

/** Detalle de la cartera anterior a ContabFlow (H-08). No genera asiento: el saldo ya está en la apertura. */
export function DocumentosApertura({ companyId, year, getToken, version }: { companyId: string; year: number; getToken: () => Promise<string>; version: string }) {
  const { toast } = useToast();
  const [lado, setLado] = useState<OpeningSide>('cxc');
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [nuevos, setNuevos] = useState<OpeningDocInput[]>([]);
  const [pegado, setPegado] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    const res = await fetch(`/api/accounting/opening-documents?companyId=${encodeURIComponent(companyId)}&year=${year}&lado=${lado}`, {
      headers: { Authorization: `Bearer ${await getToken()}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'No se pudo cargar los documentos de apertura.');
    return json as Datos;
  }, [companyId, year, lado, getToken]);

  useEffect(() => {
    let vigente = true;
    setDatos(null);
    setError('');
    cargar()
      .then((d) => vigente && setDatos(d))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
    // version cambia cuando se registra o reemplaza el asiento de apertura.
  }, [cargar, version]);

  const revisados = useMemo(
    () =>
      datos?.apertura
        ? reviewOpeningDocs(lado, nuevos, datos.terceros, datos.apertura.fecha, datos.documentos.map((d) => openingDocKey(lado, d.terceroId, d.numero)))
        : [],
    [datos, lado, nuevos]
  );

  if (error) return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>;
  if (!datos) return <p className="text-sm text-muted-foreground">Cargando documentos de apertura…</p>;
  if (!datos.apertura) return null;

  const t = TEXTO[lado];
  const saldoCents = Math.round(datos.apertura.saldo * 100);
  const sumaCents = datos.documentos.reduce((s, d) => s + Math.round(d.total * 100), 0) + revisados.reduce((s, r) => s + r.saldoCents, 0);
  const falta = saldoCents - sumaCents;
  const conError = revisados.filter((r) => r.error).length;
  const opciones = datos.terceros.map((p) => ({ value: p.id, label: p.ruc ? `${p.nombre} · ${p.ruc}` : p.nombre, keywords: `${p.nombre} ${p.ruc}` }));
  const cambiar = (i: number, cambio: Partial<OpeningDocInput>) => setNuevos((prev) => prev.map((d, j) => (j === i ? { ...d, ...cambio } : d)));

  const enviar = async (method: 'POST' | 'DELETE', extra: Record<string, unknown>, titulo: string) => {
    setOcupado(true);
    try {
      const res = await fetch('/api/accounting/opening-documents', {
        method,
        headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, year, lado, ...extra }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar.');
      if (method === 'POST') setNuevos([]);
      toast({ title: titulo });
      setDatos(await cargar());
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'No se guardó', description: e?.message });
    } finally {
      setOcupado(false);
    }
  };

  const agregarPegados = () => {
    const { docs, skipped } = parsePastedDocs(pegado);
    if (!docs.length) {
      toast({ variant: 'destructive', title: 'No hay filas con las 5 columnas.' });
      return;
    }
    if (nuevos.length + docs.length > MAX_POR_ENVIO) {
      toast({ variant: 'destructive', title: `Registra hasta ${MAX_POR_ENVIO} documentos por vez.` });
      return;
    }
    setNuevos((prev) => [...prev, ...docs.map((d) => ({ ...d, terceroId: findParty(d, datos.terceros)?.id }))]);
    setPegado('');
    toast({ title: `${docs.length} filas agregadas`, description: skipped ? `${skipped} no tenían las 5 columnas.` : undefined });
  };

  return (
    <Card data-testid="documentos-apertura">
      <CardContent className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Documentos pendientes de apertura</h2>
            <p className="text-sm text-muted-foreground">
              Detalla qué facturas forman el saldo inicial, para poder cobrarlas y pagarlas aquí. No genera asiento.
            </p>
          </div>
          <div className="flex gap-2" role="group" aria-label="Tipo de documento">
            {(['cxc', 'cxp'] as const).map((l) => (
              <Button
                key={l}
                size="sm"
                variant={lado === l ? 'default' : 'outline'}
                aria-pressed={lado === l}
                disabled={ocupado}
                onClick={() => {
                  if (l === lado) return;
                  setNuevos([]);
                  setLado(l);
                }}
              >
                {TEXTO[l].boton}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3" aria-live="polite">
          {[
            [`Saldo en la contabilidad (${fechaCorta(datos.apertura.fecha)})`, saldoCents, ''],
            ['Suma de los documentos', sumaCents, ''],
            ['Falta detallar', falta, falta < 0 ? 'text-red-700' : falta > 0 ? 'text-amber-700' : 'text-green-700'],
          ].map(([nombre, valor, color]) => (
            <div key={String(nombre)} className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">{nombre}</p>
              <p className={`text-xl font-semibold ${color}`}>{money(Number(valor) / 100)}</p>
            </div>
          ))}
        </div>
        {datos.apertura.cuenta ? (
          <p className="text-xs text-muted-foreground">
            Cuenta {datos.apertura.cuenta.code} {datos.apertura.cuenta.name}
          </p>
        ) : null}

        <h3 className="font-semibold">{t.titulo}</h3>
        {datos.documentos.length ? (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-2">{t.tercero}</th>
                  <th className="p-2">Número</th>
                  <th className="p-2">Fecha</th>
                  <th className="p-2">Vence</th>
                  <th className="p-2 text-right">Saldo inicial</th>
                  <th className="p-2 text-right">Pendiente hoy</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {datos.documentos.map((d) => (
                  <tr key={d.id} className="border-t">
                    <td className="p-2">{d.tercero}</td>
                    <td className="whitespace-nowrap p-2 font-mono">{d.numero}</td>
                    <td className="p-2">{fechaCorta(d.fecha)}</td>
                    <td className="p-2">{fechaCorta(d.vence)}</td>
                    <td className="p-2 text-right">{money(d.total)}</td>
                    <td className="p-2 text-right">{money(d.saldoPendiente)}</td>
                    <td className="p-2 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={ocupado || d.conPagos}
                        title={d.conPagos ? 'Ya tiene movimientos: revérsalos primero' : undefined}
                        aria-label={`Quitar ${d.numero}`}
                        onClick={() => void enviar('DELETE', { id: d.id }, 'Documento quitado')}
                      >
                        Quitar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {nuevos.map((d, i) => (
          <div key={i} className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-2 lg:grid-cols-[2fr_1.6fr_1fr_1fr_1fr_auto]">
            <div>
              <span className="mb-1 block text-xs text-muted-foreground">{t.tercero}</span>
              <SearchableSelect
                value={d.terceroId ?? ''}
                onValueChange={(id: string) => cambiar(i, { terceroId: id, tercero: datos.terceros.find((p) => p.id === id)?.nombre ?? '' })}
                items={opciones}
                placeholder={d.tercero || `Elige el ${t.tercero.toLowerCase()}`}
              />
            </div>
            <label className="text-xs text-muted-foreground">
              Número
              <Input className="mt-1 font-mono" value={d.numero} placeholder="001-001-000000118" onChange={(e) => cambiar(i, { numero: e.target.value })} />
            </label>
            <label className="text-xs text-muted-foreground">
              Fecha
              <Input className="mt-1" type="date" max={datos.apertura!.fecha} value={d.fecha} onChange={(e) => cambiar(i, { fecha: e.target.value })} />
            </label>
            <label className="text-xs text-muted-foreground">
              Vence
              <Input className="mt-1" type="date" value={d.vence} onChange={(e) => cambiar(i, { vence: e.target.value })} />
            </label>
            <label className="text-xs text-muted-foreground">
              Saldo pendiente
              <Input className="mt-1 text-right" inputMode="decimal" value={d.saldo} placeholder="0,00" onChange={(e) => cambiar(i, { saldo: e.target.value })} />
            </label>
            <Button className="self-end" variant="ghost" disabled={ocupado} onClick={() => setNuevos((prev) => prev.filter((_, j) => j !== i))}>
              Quitar
            </Button>
            {revisados[i]?.error ? <p className="text-xs text-red-700 sm:col-span-2 lg:col-span-6">{revisados[i].error}</p> : null}
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" disabled={ocupado || nuevos.length >= MAX_POR_ENVIO} onClick={() => setNuevos((prev) => [...prev, { ...VACIO }])}>
            Agregar documento
          </Button>
          <Link href={t.crear} className="text-sm text-primary underline">
            Crear {t.tercero.toLowerCase()}
          </Link>
          <Link href={t.ver} className="text-sm text-primary underline">
            {t.verTexto}
          </Link>
        </div>

        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Pegar varios desde Excel</summary>
          <p className="my-2 text-muted-foreground">Una fila por documento: nombre o RUC, número, fecha, vencimiento y saldo. Hasta {MAX_POR_ENVIO} por vez.</p>
          <textarea
            aria-label="Filas copiadas de Excel"
            rows={4}
            value={pegado}
            onChange={(e) => setPegado(e.target.value)}
            className="w-full rounded-md border bg-background p-2 font-mono text-xs"
          />
          <Button className="mt-2" variant="outline" size="sm" disabled={!pegado.trim()} onClick={agregarPegados}>
            Agregar filas
          </Button>
        </details>

        {conError ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">Corrige los documentos marcados para registrar.</p>
        ) : falta < 0 ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            Los documentos suman más que la contabilidad. Revisa los saldos o el asiento de apertura.
          </p>
        ) : falta > 0 ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Faltan {money(falta / 100)} por detallar. Puedes registrar lo que tienes y completar después.
          </p>
        ) : saldoCents > 0 ? (
          <p className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">Cuadra con la contabilidad.</p>
        ) : null}

        <p className="text-xs text-muted-foreground">
          No entran en el 104, el 103 ni el ATS, porque ya se declararon. Si quedó IVA de ventas a crédito por pagar, llénalo aparte en el 104.
        </p>
        <div className="flex justify-end">
          <Button
            disabled={ocupado || !nuevos.length || conError > 0 || falta < 0}
            onClick={() => void enviar('POST', { documentos: nuevos }, nuevos.length === 1 ? 'Documento registrado' : `${nuevos.length} documentos registrados`)}
          >
            {ocupado ? 'Guardando…' : 'Registrar documentos'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
