'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';

/** Cuentas canceladas listas para borrar (ítem 63, prototipo p63 aprobado). */

type Status =
  | { eligible: true; expiresOn: string; exportUntil: string; deleteBy: string; overdue: boolean }
  | { eligible: false; reason: string; exportUntil?: string };
type Candidate = { companyId: string; nombre: string; ruc: string; status: Status };
type Deleted = { companyId: string; deletedAt: string | null; docs: number; blobs: number; usersDeleted: number };
type Preview = { totalDocs: number; blobs: number; supportTickets: number; usersToDelete: number; usersToKeep: number };

const fecha = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');
const num = (n: number) => n.toLocaleString('es-EC');

function Estado({ status }: { status: Status }) {
  if (!status.eligible) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">Todavía puede exportar</span>;
  return status.overdue ? (
    <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">Fuera de plazo</span>
  ) : (
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Lista para borrar</span>
  );
}

export default function CuentasCanceladasPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [deleted, setDeleted] = useState<Deleted[]>([]);
  const [loading, setLoading] = useState(false);
  const [target, setTarget] = useState<Candidate | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmacion, setConfirmacion] = useState('');
  const [borrando, setBorrando] = useState(false);

  const headers = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, 'Content-Type': 'application/json' }), [user]);

  const cargar = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/cuentas-canceladas', { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) {
        router.replace('/dashboard');
        return;
      }
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar.');
      setCandidates(body.candidates ?? []);
      setDeleted(body.deleted ?? []);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Cuentas canceladas', description: error?.message });
    } finally {
      setLoading(false);
    }
  }, [user, headers, router, toast]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) void cargar();
  }, [isLoading, user, router, cargar]);

  const abrir = async (c: Candidate) => {
    setTarget(c);
    setPreview(null);
    setConfirmacion('');
    try {
      const res = await fetch(`/api/admin/cuentas-canceladas?companyId=${encodeURIComponent(c.companyId)}`, { headers: await headers() });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo preparar la vista previa.');
      setPreview(body.preview);
    } catch (error: any) {
      setTarget(null);
      toast({ variant: 'destructive', title: 'Vista previa', description: error?.message });
    }
  };

  const esperado = target ? target.ruc || target.companyId : '';

  const borrar = async () => {
    if (!target) return;
    setBorrando(true);
    try {
      const res = await fetch('/api/admin/cuentas-canceladas', {
        method: 'POST',
        headers: await headers(),
        body: JSON.stringify({ companyId: target.companyId, confirmacion }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo borrar.');
      toast({ title: `${target.nombre || target.companyId} borrada`, description: `${num(body.result.docs)} documentos y ${num(body.result.blobs)} archivos.` });
      setTarget(null);
      await cargar();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se borró', description: error?.message });
    } finally {
      setBorrando(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card px-6 py-5">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">Panel administrativo</p>
            <h1 className="font-headline text-2xl font-semibold">Cuentas canceladas</h1>
            <p className="text-sm text-muted-foreground">Borrado de datos al cumplirse el plazo del acuerdo de encargo.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" asChild>
              <Link href="/admin/billing">Billing</Link>
            </Button>
            <Button variant="outline" onClick={() => void cargar()} disabled={loading}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Actualizar
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-6">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <b>El borrado no se puede deshacer.</b> Solo aparecen cuentas que el dueño canceló. Se pueden borrar cuando vencen los 30 días para exportar, y el
          acuerdo obliga a hacerlo en un máximo de 90 días después.
        </div>

        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50 text-left text-xs uppercase text-muted-foreground">
                  <th className="p-3">Empresa</th>
                  <th className="p-3">Venció el plan</th>
                  <th className="p-3">Exportar hasta</th>
                  <th className="p-3">Borrar antes del</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.companyId} className="border-b last:border-0">
                    <td className="p-3">
                      <b>{c.nombre || 'Sin nombre'}</b>
                      <div className="text-xs text-muted-foreground">{c.ruc || c.companyId}</div>
                    </td>
                    <td className="p-3">{c.status.eligible ? fecha(c.status.expiresOn) : '—'}</td>
                    <td className="p-3">{fecha(c.status.exportUntil)}</td>
                    <td className="p-3">{c.status.eligible ? fecha(c.status.deleteBy) : '—'}</td>
                    <td className="p-3">
                      <Estado status={c.status} />
                      {!c.status.eligible && !c.status.exportUntil ? <div className="mt-1 text-xs text-muted-foreground">{c.status.reason}</div> : null}
                    </td>
                    <td className="p-3 text-right">
                      {c.status.eligible ? (
                        <Button variant="outline" size="sm" onClick={() => void abrir(c)}>
                          Revisar y borrar
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!candidates.length ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-muted-foreground">
                      {loading ? 'Cargando…' : 'No hay cuentas canceladas.'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <div>
          <h2 className="text-base font-semibold">Borradas recientemente</h2>
          <Card className="mt-2">
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50 text-left text-xs uppercase text-muted-foreground">
                    <th className="p-3">Empresa (id)</th>
                    <th className="p-3">Fecha</th>
                    <th className="p-3 text-right">Documentos</th>
                    <th className="p-3 text-right">Archivos</th>
                    <th className="p-3 text-right">Accesos borrados</th>
                  </tr>
                </thead>
                <tbody>
                  {deleted.map((d) => (
                    <tr key={d.companyId} className="border-b last:border-0">
                      <td className="p-3 font-mono text-xs">{d.companyId}</td>
                      <td className="p-3">{fecha(d.deletedAt)}</td>
                      <td className="p-3 text-right tabular-nums">{num(d.docs)}</td>
                      <td className="p-3 text-right tabular-nums">{num(d.blobs)}</td>
                      <td className="p-3 text-right tabular-nums">{num(d.usersDeleted)}</td>
                    </tr>
                  ))}
                  {!deleted.length ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted-foreground">
                        Todavía no se ha borrado ninguna cuenta.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </CardContent>
          </Card>
          <p className="mt-2 text-xs text-muted-foreground">El registro de borrado no guarda nombre, RUC ni correos: solo el id, las fechas y los totales.</p>
        </div>
      </main>

      <Dialog open={!!target} onOpenChange={(open) => !open && !borrando && setTarget(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Borrar {target?.nombre || target?.companyId}</DialogTitle>
            <DialogDescription>Esto se borra para siempre:</DialogDescription>
          </DialogHeader>
          {preview ? (
            <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
              <span>Documentos de la empresa (asientos, facturas, compras, configuración…)</span>
              <b className="text-right tabular-nums">{num(preview.totalDocs)}</b>
              <span>Archivos (imágenes y PDF)</span>
              <b className="text-right tabular-nums">{num(preview.blobs)}</b>
              <span>Tickets de soporte</span>
              <b className="text-right tabular-nums">{num(preview.supportTickets)}</b>
              <span>Accesos que se borran (sin otra empresa)</span>
              <b className="text-right tabular-nums">{num(preview.usersToDelete)}</b>
              <span>Accesos que se conservan (están en otra empresa)</span>
              <b className="text-right tabular-nums">{num(preview.usersToKeep)}</b>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Calculando qué se borra…
            </p>
          )}
          <p className="text-xs text-muted-foreground">Se conservan los pagos y facturas de la suscripción, que ContabFlow debe guardar por ley.</p>
          <label className="block text-sm">
            Escribe {target?.ruc ? 'el RUC' : 'el id'} <b>{esperado}</b> para confirmar
            <Input className="mt-1.5" value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} autoComplete="off" />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)} disabled={borrando}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={!preview || borrando || confirmacion.trim() !== esperado} onClick={() => void borrar()}>
              {borrando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Borrar definitivamente
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
