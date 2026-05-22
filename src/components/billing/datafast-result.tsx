'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Clock3, Loader2, XCircle } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type DatafastStatus = {
  status: 'approved' | 'pending' | 'declined';
  approved: boolean;
  pending?: boolean;
  resultCode: string;
  resultDescription: string;
  paymentBrand?: string | null;
  amount?: string | number | null;
  requestedPlan?: string | null;
  planExpiresAt?: string | null;
};

type DatafastDiagnostics = {
  environment?: string;
  phase?: string;
  baseUrl?: string;
  currency?: string;
  entityIdLast6?: string | null;
  tokenLast6?: string | null;
  tokenLength?: number;
  authSource?: string | null;
  authFormat?: string;
  missing?: string[];
  resourcePath?: string | null;
  storedCheckoutId?: string | null;
  resourceCheckoutId?: string | null;
};

function formatMoney(value: string | number | null | undefined) {
  const numberValue = Number(value || 0);
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
  }).format(numberValue);
}

export function DatafastResult() {
  const { user, userProfile, isLoading } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<DatafastStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<DatafastDiagnostics | null>(null);
  const isPending = status?.status === 'pending' || status?.pending;

  const params = useMemo(
    () => ({
      companyId: searchParams.get('companyId') || userProfile?.activeCompanyId || '',
      transactionId: searchParams.get('transactionId') || '',
      resourcePath: searchParams.get('resourcePath') || '',
    }),
    [searchParams, userProfile?.activeCompanyId]
  );

  useEffect(() => {
    if (isLoading) return;

    const currentUser = user;

    if (!currentUser) {
      router.replace('/login');
      return;
    }

    if (!params.companyId || !params.transactionId || !params.resourcePath) {
      setError('Faltan datos de retorno de Datafast para consultar la transacción.');
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function loadStatus() {
      setLoading(true);
      setError(null);

      try {
        const token = await currentUser!.getIdToken();
        const response = await fetch('/api/billing/datafast/status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(params),
        });

        const payload = await response.json();
        if (!response.ok) {
          setDiagnostics(payload.diagnostics || null);
          throw new Error(payload.error || 'No se pudo consultar Datafast.');
        }

        if (!cancelled) {
          setStatus(payload);
        }
      } catch (statusError: any) {
        if (!cancelled) {
          setError(statusError.message || 'No se pudo consultar Datafast.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadStatus();

    return () => {
      cancelled = true;
    };
  }, [isLoading, params, router, user]);

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <Button asChild variant="outline" className="mb-5">
          <Link href="/pricing">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Volver a planes
          </Link>
        </Button>

        {loading ? (
          <Card>
            <CardContent className="flex min-h-[280px] items-center justify-center">
              <div className="text-center">
                <Loader2 className="mx-auto mb-4 h-8 w-8 animate-spin text-blue-600" />
                <p className="font-medium">Consultando estado de pago...</p>
              </div>
            </CardContent>
          </Card>
        ) : error ? (
          <Alert variant="destructive">
            <AlertTitle>No se pudo validar el pago</AlertTitle>
            <AlertDescription>
              <p>{error}</p>
              {diagnostics ? (
                <div className="mt-4 rounded-md border border-red-200 bg-white p-3 text-xs text-red-900">
                  <p className="mb-2 font-semibold">Diagnostico Datafast leido por ContabFlow</p>
                  <dl className="grid gap-1 sm:grid-cols-2">
                    <div>
                      <dt className="font-medium">Base URL</dt>
                      <dd>{diagnostics.baseUrl || 'No definida'}</dd>
                    </div>
                    <div>
                      <dt className="font-medium">Fase / ambiente</dt>
                      <dd>
                        {diagnostics.phase || 'N/D'} / {diagnostics.environment || 'N/D'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium">EntityId final</dt>
                      <dd>{diagnostics.entityIdLast6 || 'No definido'}</dd>
                    </div>
                    <div>
                      <dt className="font-medium">Token final</dt>
                      <dd>
                        {diagnostics.tokenLast6 || 'No definido'} ({diagnostics.tokenLength || 0} caracteres)
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium">Fuente token</dt>
                      <dd>{diagnostics.authSource || 'No definida'}</dd>
                    </div>
                    <div>
                      <dt className="font-medium">Formato / moneda</dt>
                      <dd>
                        {diagnostics.authFormat || 'N/D'} / {diagnostics.currency || 'N/D'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium">Checkout guardado</dt>
                      <dd className="break-all">{diagnostics.storedCheckoutId || 'No disponible'}</dd>
                    </div>
                    <div>
                      <dt className="font-medium">Checkout retorno</dt>
                      <dd className="break-all">{diagnostics.resourceCheckoutId || 'No disponible'}</dd>
                    </div>
                  </dl>
                  {diagnostics.resourcePath ? (
                    <p className="mt-2 break-all">
                      <span className="font-medium">resourcePath:</span> {diagnostics.resourcePath}
                    </p>
                  ) : null}
                  {diagnostics.missing && diagnostics.missing.length > 0 ? (
                    <p className="mt-2 font-medium">Faltan: {diagnostics.missing.join(', ')}</p>
                  ) : null}
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : status ? (
          <Card className="overflow-hidden">
            <div
              className={
                status.approved ? 'h-2 bg-emerald-500' : isPending ? 'h-2 bg-amber-500' : 'h-2 bg-red-500'
              }
            />
            <CardHeader>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    {status.approved ? (
                      <CheckCircle2 className="h-7 w-7 text-emerald-600" />
                    ) : isPending ? (
                      <Clock3 className="h-7 w-7 text-amber-600" />
                    ) : (
                      <XCircle className="h-7 w-7 text-red-600" />
                    )}
                    {status.approved ? 'Pago aprobado' : isPending ? 'Pago pendiente' : 'Pago no aprobado'}
                  </CardTitle>
                  <CardDescription>
                    {isPending
                      ? 'Datafast todavia no confirma aprobacion o rechazo. El plan no se activa hasta recibir aprobacion.'
                      : 'Resultado recibido desde Datafast y registrado en billing.'}
                  </CardDescription>
                </div>
                <Badge className={status.approved ? 'bg-emerald-600' : isPending ? 'bg-amber-600' : 'bg-red-600'}>
                  {status.resultCode}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-white p-4">
                <p className="font-medium">{status.resultDescription || 'Sin descripción del gateway.'}</p>
              </div>

              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-md bg-muted/60 p-3">
                  <p className="text-muted-foreground">Monto</p>
                  <p className="font-semibold">{formatMoney(status.amount)}</p>
                </div>
                <div className="rounded-md bg-muted/60 p-3">
                  <p className="text-muted-foreground">Marca</p>
                  <p className="font-semibold">{status.paymentBrand || 'No disponible'}</p>
                </div>
                <div className="rounded-md bg-muted/60 p-3">
                  <p className="text-muted-foreground">Plan solicitado</p>
                  <p className="font-semibold">{status.requestedPlan || 'No disponible'}</p>
                </div>
                <div className="rounded-md bg-muted/60 p-3">
                  <p className="text-muted-foreground">Vigencia</p>
                  <p className="font-semibold">
                    {status.planExpiresAt
                      ? new Intl.DateTimeFormat('es-EC', {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        }).format(new Date(status.planExpiresAt))
                      : 'Pendiente'}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
