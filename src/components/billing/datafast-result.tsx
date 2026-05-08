'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type DatafastStatus = {
  status: 'approved' | 'declined';
  approved: boolean;
  resultCode: string;
  resultDescription: string;
  paymentBrand?: string | null;
  amount?: string | number | null;
  requestedPlan?: string | null;
  planExpiresAt?: string | null;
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
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : status ? (
          <Card className="overflow-hidden">
            <div className={status.approved ? 'h-2 bg-emerald-500' : 'h-2 bg-red-500'} />
            <CardHeader>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    {status.approved ? (
                      <CheckCircle2 className="h-7 w-7 text-emerald-600" />
                    ) : (
                      <XCircle className="h-7 w-7 text-red-600" />
                    )}
                    {status.approved ? 'Pago aprobado' : 'Pago no aprobado'}
                  </CardTitle>
                  <CardDescription>
                    Resultado recibido desde Datafast y registrado en billing.
                  </CardDescription>
                </div>
                <Badge className={status.approved ? 'bg-emerald-600' : 'bg-red-600'}>
                  {status.resultCode}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-white p-4">
                <p className="font-medium">{status.resultDescription || 'Sin descripción del gateway.'}</p>
              </div>

              <div className="grid gap-3 text-sm md:grid-cols-2">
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
