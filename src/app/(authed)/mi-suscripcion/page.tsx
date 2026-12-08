'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, Download, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useCompanyAccess } from '@/hooks/use-company-access';

type Estado = {
  plan: string;
  planName: string;
  planExpiresAt: string | null;
  planVencido: boolean;
  cancelada: boolean;
  exportarHasta: string | null;
};

const fecha = (value: string | null) => {
  if (!value) return 'sin fecha';
  const [y, m, d] = (value.length > 10 ? new Date(value).toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' }) : value).split('-');
  return `${d}/${m}/${y}`;
};

export default function MiSuscripcionPage() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId || '';
  const { role } = useCompanyAccess();
  const esDueno = String(role || '').toLowerCase() === 'owner';
  const [estado, setEstado] = useState<Estado | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState<'' | 'exportar' | 'cancelar' | 'reactivar'>('');
  const [motivo, setMotivo] = useState('');

  const pedir = useCallback(
    async (method: 'GET' | 'POST' | 'DELETE', body?: Record<string, unknown>) => {
      if (!user) throw new Error('Sesión no disponible.');
      const token = await user.getIdToken();
      const query = method === 'POST' ? '' : `?companyId=${encodeURIComponent(companyId)}`;
      const response = await fetch(`/api/billing/cancelacion${query}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ companyId, ...body }) : undefined,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo completar la acción.');
      return result as Estado;
    },
    [companyId, user]
  );

  useEffect(() => {
    if (!companyId || !user) return;
    setCargando(true);
    pedir('GET')
      .then(setEstado)
      .catch((error) => toast({ variant: 'destructive', title: 'Mi suscripción', description: error.message }))
      .finally(() => setCargando(false));
  }, [companyId, pedir, toast, user]);

  const exportar = async () => {
    if (!user) return;
    setOcupado('exportar');
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/company/backups?companyId=${encodeURIComponent(companyId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudieron exportar los datos.');
      const blob = new Blob([JSON.stringify(result.backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `contabflow-datos-${companyId}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast({ title: 'Datos descargados', description: 'Guarda el archivo en un lugar seguro.' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se pudo exportar', description: error.message });
    } finally {
      setOcupado('');
    }
  };

  const cancelar = async () => {
    setOcupado('cancelar');
    try {
      setEstado(await pedir('POST', { motivo }));
      toast({ title: 'Suscripción cancelada', description: 'Seguirás teniendo acceso hasta la fecha de vencimiento.' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se pudo cancelar', description: error.message });
    } finally {
      setOcupado('');
    }
  };

  const reactivar = async () => {
    setOcupado('reactivar');
    try {
      setEstado(await pedir('DELETE'));
      toast({ title: 'Cancelación anulada', description: 'Tu suscripción sigue activa.' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se pudo reactivar', description: error.message });
    } finally {
      setOcupado('');
    }
  };

  return (
    <div className="flex flex-col gap-6 p-4 md:p-8">
      <div className="flex items-center gap-3">
        <SidebarTrigger className="md:hidden" />
        <div>
          <h1 className="text-2xl font-semibold">Mi suscripción</h1>
          <p className="text-sm text-muted-foreground">Estado del plan, descarga de tus datos y cancelación.</p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5" /> Plan actual
          </CardTitle>
          <CardDescription>Los planes se pagan por 30 días y no se cobran solos: tú decides cuándo renovar.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {cargando || !estado ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-lg font-medium">Plan {estado.planName}</span>
                {estado.cancelada ? (
                  <Badge variant="secondary">Cancelada</Badge>
                ) : estado.planVencido ? (
                  <Badge variant="destructive">Vencido</Badge>
                ) : (
                  <Badge>Activo</Badge>
                )}
              </div>
              <p className="text-sm">
                {estado.planVencido ? 'Venció el ' : 'Vigente hasta el '}
                <strong>{fecha(estado.planExpiresAt)}</strong>.
              </p>
              {estado.cancelada && (
                <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Pediste cancelar. Conservas el acceso hasta el {fecha(estado.planExpiresAt)} y luego tienes hasta el{' '}
                  {fecha(estado.exportarHasta)} para descargar tus datos. Después se eliminarán según el{' '}
                  <Link href="/acuerdo-encargo" className="underline">
                    Acuerdo de Encargo del Tratamiento de Datos
                  </Link>
                  .
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link href="/pricing">Renovar o cambiar de plan</Link>
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-5 w-5" /> Descargar todos mis datos
          </CardTitle>
          <CardDescription>
            Un archivo JSON con toda la información de la empresa: clientes, proveedores, productos, comprobantes
            (incluidos los XML autorizados por el SRI), compras, asientos, cobros y pagos. Funciona aunque el plan esté
            vencido.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={exportar} disabled={!companyId || ocupado !== ''} variant="outline">
            {ocupado === 'exportar' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Descargar mis datos
          </Button>
        </CardContent>
      </Card>

      {esDueno && estado && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <XCircle className="h-5 w-5" /> {estado.cancelada ? 'Reactivar suscripción' : 'Cancelar suscripción'}
            </CardTitle>
            <CardDescription>
              {estado.cancelada
                ? 'Si cambiaste de opinión, anula la cancelación y volverás a recibir los avisos de renovación.'
                : 'Al cancelar no pierdes el acceso de inmediato: sigues usando ContabFlow hasta la fecha de vencimiento y dejamos de pedirte que renueves.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {estado.cancelada ? (
              <Button onClick={reactivar} disabled={ocupado !== ''} variant="outline">
                {ocupado === 'reactivar' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
                Anular la cancelación
              </Button>
            ) : (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" disabled={ocupado !== ''}>
                    Cancelar suscripción
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>¿Cancelar la suscripción?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Seguirás teniendo acceso hasta el {fecha(estado.planExpiresAt)}. Después tendrás hasta el{' '}
                      {fecha(estado.exportarHasta)} para descargar tus datos; luego se eliminarán. Puedes anular la
                      cancelación antes de esa fecha.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <Textarea
                    value={motivo}
                    onChange={(event) => setMotivo(event.target.value)}
                    placeholder="¿Por qué te vas? (opcional, nos ayuda a mejorar)"
                    maxLength={500}
                  />
                  <AlertDialogFooter>
                    <AlertDialogCancel>Volver</AlertDialogCancel>
                    <AlertDialogAction onClick={cancelar}>Sí, cancelar</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
