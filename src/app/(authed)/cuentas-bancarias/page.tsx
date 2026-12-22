'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CreditCard, Landmark, Loader2, Pencil, Plus, Power, Wallet } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { BANCOS_ECUADOR, TIPOS_CUENTA, USOS, usoPermite, type MapaUsos, type TipoCuenta, type UsoId } from '@/lib/money-accounts';
import { cn } from '@/lib/utils';

/** Bancos, cajas y tarjetas de la empresa y para qué se usa cada una (O-26, prototipo aprobado). */

type Cuenta = {
  id: string;
  tipo: TipoCuenta;
  nombre: string;
  clase: 'corriente' | 'ahorros' | null;
  numero: string;
  etiqueta: string;
  accountId: string;
  code: string;
  accountName: string;
  activa: boolean;
  otrosUsos: string[];
  saldoFecha: string | null;
  saldoEstado: number | null;
  saldo: number;
};
type Vinculable = { id: string; code: string; name: string; pasivo: boolean };
type Datos = { cuentas: Cuenta[]; usos: MapaUsos; sugeridas: Partial<Record<UsoId, string>>; vinculables: Vinculable[] };
type Form = {
  id: string;
  tipo: TipoCuenta;
  nombre: string;
  clase: string;
  numero: string;
  accountId: string;
  saldoFecha: string;
  saldoEstado: string;
  usos: UsoId[];
  otros: string;
};

const NUEVA = 'nueva';
const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaCorta = (iso: string) => iso.split('-').reverse().join('/');
const ICONO = { banco: Landmark, caja: Wallet, tarjeta: CreditCard };
const vacio = (): Form => ({ id: '', tipo: 'banco', nombre: '', clase: 'corriente', numero: '', accountId: NUEVA, saldoFecha: hoyEcuador(), saldoEstado: '', usos: [], otros: '' });

export default function CuentasBancariasPage() {
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId ?? '';
  const { toast } = useToast();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saldoLibros, setSaldoLibros] = useState<number | null>(0);
  const [ocupado, setOcupado] = useState(false);

  const pedir = useCallback(
    async (method: string, params: Record<string, unknown>) => {
      const headers = { Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' };
      const res =
        method === 'GET'
          ? await fetch(`/api/cuentas-bancarias?${new URLSearchParams({ companyId, ...(params as Record<string, string>) })}`, { headers })
          : await fetch('/api/cuentas-bancarias', { method, headers, body: JSON.stringify({ companyId, ...params }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo completar la operación.');
      return data;
    },
    [user, companyId]
  );

  const cargar = useCallback(async () => {
    if (!user || !companyId) return;
    try {
      const d = await pedir('GET', {});
      setDatos({ cuentas: d.cuentas ?? [], usos: d.usos ?? {}, sugeridas: d.sugeridas ?? {}, vinculables: d.vinculables ?? [] });
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Cuentas bancarias', description: e.message });
    }
  }, [user, companyId, pedir, toast]);

  useEffect(() => {
    setDatos(null);
    setForm(null);
    void cargar();
  }, [cargar]);

  // Saldo en libros a la fecha del estado de cuenta.
  const cuentaForm = form?.accountId ?? '';
  const fechaForm = form?.saldoFecha ?? '';
  useEffect(() => {
    if (!cuentaForm || cuentaForm === NUEVA) return setSaldoLibros(0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaForm)) return setSaldoLibros(null);
    let vigente = true;
    setSaldoLibros(null);
    pedir('GET', { accountId: cuentaForm, fecha: fechaForm })
      .then((d) => vigente && setSaldoLibros(Number(d.saldo) || 0))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [cuentaForm, fechaForm, pedir]);

  const hacer = async (method: string, params: Record<string, unknown>, ok: string) => {
    setOcupado(true);
    try {
      await pedir(method, params);
      toast({ title: ok });
      await cargar();
      return true;
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Cuentas bancarias', description: e.message });
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const guardar = async () => {
    if (!form) return;
    const { id, otros, accountId, ...resto } = form;
    const params = {
      ...resto,
      saldoFecha: form.saldoEstado === '' ? '' : form.saldoFecha,
      otrosUsos: otros.split(',').map((x) => x.trim()).filter(Boolean),
      ...(id ? { id } : { accountId: accountId === NUEVA ? '' : accountId }),
    };
    if (await hacer(id ? 'PATCH' : 'POST', params, id ? 'Cuenta actualizada' : 'Cuenta registrada')) setForm(null);
  };

  const abrir = (c: Cuenta) =>
    setForm({
      id: c.id,
      tipo: c.tipo,
      nombre: c.nombre,
      clase: c.clase ?? 'corriente',
      numero: c.numero,
      accountId: c.accountId,
      saldoFecha: c.saldoFecha ?? hoyEcuador(),
      saldoEstado: c.saldoEstado == null ? '' : String(c.saldoEstado),
      usos: USOS.filter((u) => datos?.usos[u.id] === c.accountId).map((u) => u.id),
      otros: c.otrosUsos.join(', '),
    });

  const activas = useMemo(() => (datos?.cuentas ?? []).filter((c) => c.activa), [datos]);
  const nombreDe = (accountId?: string) => activas.find((c) => c.accountId === accountId)?.etiqueta;
  const usosDe = (c: Cuenta) =>
    USOS.filter((u) => datos?.usos[u.id] === c.accountId || (!datos?.usos[u.id] && datos?.sugeridas[u.id] === c.accountId));
  const signo = form?.tipo === 'tarjeta' ? -1 : 1;
  const diferencia = form && form.saldoEstado !== '' && saldoLibros !== null ? Math.round((Number(form.saldoEstado) - saldoLibros * signo) * 100) / 100 : null;
  const enlazables = [
    { value: NUEVA, label: 'Crear una cuenta contable nueva' },
    ...[
      ...(datos?.cuentas ?? []).filter((c) => !c.id && c.tipo === form?.tipo).map((c) => ({ id: c.accountId, code: c.code, name: c.accountName })),
      ...(datos?.vinculables ?? []).filter((v) => v.pasivo === (form?.tipo === 'tarjeta')),
      ...(datos?.cuentas ?? []).filter((c) => form?.id && c.id === form.id).map((c) => ({ id: c.accountId, code: c.code, name: c.accountName })),
    ].map((a) => ({ value: a.id, label: `${a.code} ${a.name}` })),
  ];

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="form-ribbon flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-blue-100 px-6 py-2">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div>
            <h1 className="font-headline text-2xl font-semibold text-foreground">Cuentas bancarias</h1>
            <p className="text-sm text-muted-foreground">Bancos, cajas y tarjetas, y para qué se usa cada una</p>
          </div>
        </div>
        <Button onClick={() => setForm(vacio())} disabled={!datos}>
          <Plus className="mr-2 h-4 w-4" />
          Nueva cuenta
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl space-y-6">
          {form ? (
            <Card>
              <CardHeader>
                <CardTitle>{form.id ? 'Editar cuenta' : 'Nueva cuenta'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {!form.id ? (
                  <div className="inline-flex flex-wrap overflow-hidden rounded-md border text-sm" role="radiogroup" aria-label="Tipo de cuenta">
                    {(Object.keys(TIPOS_CUENTA) as TipoCuenta[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="radio"
                        aria-checked={form.tipo === t}
                        onClick={() => setForm({ ...form, tipo: t, accountId: NUEVA, numero: '', usos: form.usos.filter((u) => usoPermite(u, t)) })}
                        className={cn('px-4 py-2', form.tipo === t ? 'bg-[#1e61f0] font-semibold text-white' : 'hover:bg-muted')}
                      >
                        {TIPOS_CUENTA[t]}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="cb-nombre">{form.tipo === 'caja' ? 'Nombre de la caja' : 'Banco o cooperativa'}</Label>
                    <Input
                      id="cb-nombre"
                      list={form.tipo === 'caja' ? undefined : 'cb-bancos'}
                      value={form.nombre}
                      maxLength={80}
                      placeholder={form.tipo === 'caja' ? 'Caja chica' : 'Escribe para buscar'}
                      onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                    />
                    <datalist id="cb-bancos">
                      {BANCOS_ECUADOR.map((b) => (
                        <option key={b} value={b} />
                      ))}
                    </datalist>
                  </div>
                  {form.tipo === 'banco' ? (
                    <div className="space-y-1">
                      <Label htmlFor="cb-clase">Tipo de cuenta</Label>
                      <select
                        id="cb-clase"
                        className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={form.clase}
                        onChange={(e) => setForm({ ...form, clase: e.target.value })}
                      >
                        <option value="corriente">Corriente</option>
                        <option value="ahorros">Ahorros</option>
                      </select>
                    </div>
                  ) : null}
                  {form.tipo !== 'caja' ? (
                    <div className="space-y-1">
                      <Label htmlFor="cb-numero">{form.tipo === 'banco' ? 'Número de cuenta' : 'Últimos 4 números de la tarjeta'}</Label>
                      <Input
                        id="cb-numero"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={form.tipo === 'banco' ? 24 : 4}
                        value={form.numero}
                        onChange={(e) => setForm({ ...form, numero: e.target.value.replace(/[^\d\s-]/g, '') })}
                      />
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="min-w-0 space-y-1">
                    <Label>Cuenta contable</Label>
                    <SearchableSelect
                      ariaLabel="Cuenta contable"
                      disabled={Boolean(form.id)}
                      value={form.accountId}
                      onValueChange={(v) => setForm({ ...form, accountId: v })}
                      searchPlaceholder="Código o nombre…"
                      items={enlazables}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="cb-fecha">Saldo a la fecha</Label>
                    <Input id="cb-fecha" type="date" value={form.saldoFecha} onChange={(e) => setForm({ ...form, saldoFecha: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="cb-saldo">{form.tipo === 'banco' ? 'Saldo del estado de cuenta' : form.tipo === 'caja' ? 'Dinero contado' : 'Deuda de la tarjeta'}</Label>
                    <Input
                      id="cb-saldo"
                      type="number"
                      step="0.01"
                      placeholder="Opcional"
                      value={form.saldoEstado}
                      onChange={(e) => setForm({ ...form, saldoEstado: e.target.value })}
                    />
                  </div>
                </div>

                {diferencia !== null && saldoLibros !== null ? (
                  <Alert className={diferencia === 0 ? 'border-green-200 bg-green-50 text-green-900' : 'border-amber-200 bg-amber-50 text-amber-900'}>
                    <AlertDescription>
                      {diferencia === 0 ? (
                        <>Coincide con los libros ({money(saldoLibros * signo)}).</>
                      ) : (
                        <>
                          En libros: {money(saldoLibros * signo)}. Diferencia: {money(diferencia)}. Guardar la cuenta no crea ningún asiento. Si es el saldo con el que empezaste,
                          regístralo en{' '}
                          <Link href="/saldos-iniciales" className="font-medium underline">
                            Saldos iniciales
                          </Link>
                          .
                        </>
                      )}
                    </AlertDescription>
                  </Alert>
                ) : null}

                {form.tipo === 'tarjeta' ? (
                  <p className="text-sm text-muted-foreground">Se sugiere sola cuando eliges «Tarjeta de crédito» al pagar a un proveedor. El pago queda como deuda de la tarjeta.</p>
                ) : (
                  <div className="grid gap-5 sm:grid-cols-2">
                    {[true, false].map((conectado) => {
                      const lista = USOS.filter((u) => u.conectado === conectado && usoPermite(u.id, form.tipo));
                      return (
                        <fieldset key={String(conectado)} className="space-y-2">
                          <legend className="mb-2 text-sm font-medium">
                            {conectado ? 'ContabFlow elegirá esta cuenta en' : 'Solo como referencia, sin pantalla propia'}
                          </legend>
                          {lista.map((u) => {
                            const otra = datos?.usos[u.id] && datos.usos[u.id] !== form.accountId ? nombreDe(datos.usos[u.id]) : '';
                            return (
                              <label key={u.id} className="flex cursor-pointer items-start gap-2 text-sm">
                                <Checkbox
                                  className="mt-0.5"
                                  checked={form.usos.includes(u.id)}
                                  onCheckedChange={(v) => setForm({ ...form, usos: v ? [...form.usos, u.id] : form.usos.filter((x) => x !== u.id) })}
                                />
                                <span>
                                  {u.nombre}
                                  {otra ? <span className="block text-xs text-amber-800">Hoy lo tiene {otra}; pasará a esta.</span> : null}
                                </span>
                              </label>
                            );
                          })}
                          {!conectado ? (
                            <div className="space-y-1 pt-1">
                              <Label htmlFor="cb-otros">Otros usos</Label>
                              <Input id="cb-otros" placeholder="Sepáralos con comas" value={form.otros} onChange={(e) => setForm({ ...form, otros: e.target.value })} />
                            </div>
                          ) : null}
                        </fieldset>
                      );
                    })}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setForm(null)} disabled={ocupado}>
                    Cancelar
                  </Button>
                  <Button onClick={() => void guardar()} disabled={ocupado}>
                    {ocupado ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    Guardar cuenta
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Tus cuentas</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {!datos ? (
                <div className="space-y-3 p-6">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              ) : datos.cuentas.length === 0 ? (
                <p className="p-6 text-sm text-muted-foreground">Todavía no hay cuentas. Registra la primera con «Nueva cuenta».</p>
              ) : (
                datos.cuentas.map((c) => {
                  const Icono = ICONO[c.tipo];
                  return (
                    <div key={c.id || c.accountId} className={cn('flex flex-wrap items-center gap-4 border-t px-6 py-4', !c.activa && 'bg-muted/40')}>
                      <Icono className="h-5 w-5 shrink-0 text-[#1e61f0]" aria-hidden />
                      <div className="min-w-0 flex-1 basis-64">
                        <p className="font-semibold">
                          {c.etiqueta}
                          {!c.activa ? <Badge variant="outline" className="ml-2 font-normal">Inactiva</Badge> : null}
                          {!c.id ? <Badge variant="outline" className="ml-2 border-amber-300 bg-amber-50 font-normal text-amber-900">Faltan sus datos</Badge> : null}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {c.code} {c.accountName}
                        </p>
                        {c.activa ? (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {usosDe(c).map((u) => (
                              <Badge key={u.id} variant="secondary" className="bg-blue-50 font-normal text-blue-900">
                                {u.nombre}
                              </Badge>
                            ))}
                            {c.otrosUsos.map((u) => (
                              <Badge key={u} variant="outline" className="font-normal">
                                {u}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">{c.tipo === 'tarjeta' ? 'Deuda en libros' : 'Saldo en libros'}</p>
                        <p className="font-semibold tabular-nums">{money(c.saldo)}</p>
                        {c.saldoFecha && c.saldoEstado != null ? (
                          <p className="text-xs text-muted-foreground">
                            Declarado al {fechaCorta(c.saldoFecha)}: {money(c.saldoEstado)}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex gap-1">
                        {c.id ? (
                          <>
                            {c.activa ? (
                              <Button variant="ghost" size="icon" aria-label={`Editar ${c.etiqueta}`} onClick={() => abrir(c)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                            ) : null}
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={ocupado}
                              aria-label={`${c.activa ? 'Desactivar' : 'Activar'} ${c.etiqueta}`}
                              title={c.activa ? 'Desactivar' : 'Activar'}
                              onClick={() => void hacer('PATCH', { id: c.id, activa: !c.activa }, c.activa ? 'Cuenta desactivada' : 'Cuenta activada')}
                            >
                              <Power className="h-4 w-4" />
                            </Button>
                          </>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => setForm({ ...vacio(), tipo: c.tipo, nombre: c.tipo === 'caja' ? c.nombre : '', accountId: c.accountId, usos: USOS.filter((u) => datos.usos[u.id] === c.accountId).map((u) => u.id) })}>
                            Completar datos
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {datos && activas.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Cuenta para cada uso</CardTitle>
                <CardDescription>Es la que aparece elegida. En cada pago o cobro puedes cambiarla solo para esa operación.</CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Uso</TableHead>
                      <TableHead className="w-1/2">Cuenta</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {USOS.filter((u) => u.conectado).map((u) => (
                      <TableRow key={u.id}>
                        <TableCell>
                          <p className="font-medium">{u.nombre}</p>
                          <p className="text-xs text-muted-foreground">{u.donde}</p>
                        </TableCell>
                        <TableCell>
                          <SearchableSelect
                            ariaLabel={`Cuenta para ${u.nombre}`}
                            disabled={ocupado}
                            value={datos.usos[u.id] || datos.sugeridas[u.id] || ''}
                            placeholder={u.id === 'efectivo' ? 'Registra una caja' : 'Registra un banco'}
                            onValueChange={(v) => void hacer('PATCH', { uso: u.id, accountId: v }, 'Uso actualizado')}
                            items={activas.filter((c) => usoPermite(u.id, c.tipo)).map((c) => ({ value: c.accountId, label: c.etiqueta, keywords: c.code }))}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </main>
    </div>
  );
}
