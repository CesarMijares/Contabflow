'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type PlanId = 'basic' | 'pro' | 'enterprise';

type DatafastCheckout = {
  checkoutId: string;
  widgetUrl: string;
  shopperResultUrl: string;
  merchantTransactionId: string;
  amount: number;
  requestedPlan: PlanId;
  requestedPlanName: string;
  taxes: {
    base0: number;
    baseImp: number;
    iva: number;
    total: number;
  };
};

type DatafastDiagnostics = {
  baseUrl?: string;
  environment?: string;
  phase?: string;
  entityIdLast6?: string | null;
  tokenLast6?: string | null;
  tokenLength?: number;
  authSource?: string | null;
  authFormat?: string;
  currency?: string;
  missing?: string[];
};

declare global {
  interface Window {
    wpwlOptions?: Record<string, unknown>;
  }
}

const validPlans = new Set(['basic', 'pro', 'enterprise']);

/** Se fija en el build: "production" solo cuando Datafast entregó las credenciales de producción. */
const DATAFAST_PRODUCCION = process.env.NEXT_PUBLIC_DATAFAST_ENV === 'production';

function formatMoney(value: number) {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
  }).format(value || 0);
}

export function DatafastTestCheckout() {
  const { user, userProfile, isLoading } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const [checkout, setCheckout] = useState<DatafastCheckout | null>(null);
  const [loadingCheckout, setLoadingCheckout] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<DatafastDiagnostics | null>(null);

  const requestedPlan = useMemo(() => {
    const plan = String(searchParams.get('plan') || '').trim().toLowerCase();
    return validPlans.has(plan) ? (plan as PlanId) : null;
  }, [searchParams]);

  useEffect(() => {
    if (isLoading) return;

    const currentUser = user;

    if (!currentUser) {
      router.replace('/login');
      return;
    }

    if (!requestedPlan) {
      setError('Selecciona un plan válido para iniciar el pago Datafast.');
      setLoadingCheckout(false);
      return;
    }

    const companyId = userProfile?.activeCompanyId;
    if (!companyId) {
      setError('No hay empresa activa para asociar el pago.');
      setLoadingCheckout(false);
      return;
    }

    let cancelled = false;

    async function loadCheckout() {
      setLoadingCheckout(true);
      setError(null);

      try {
        const token = await currentUser!.getIdToken();
        const response = await fetch('/api/billing/datafast/checkout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            companyId,
            requestedPlan,
            currentPlan: userProfile?.plan || 'trial',
          }),
        });

        const payload = await response.json();
        if (!response.ok) {
          setDiagnostics(payload.diagnostics || null);
          throw new Error(payload.error || 'No se pudo iniciar Datafast.');
        }

        if (!cancelled) {
          setCheckout(payload);
        }
      } catch (checkoutError: any) {
        if (!cancelled) {
          setError(checkoutError.message || 'No se pudo iniciar Datafast.');
          toast({
            variant: 'destructive',
            title: 'Datafast',
            description: checkoutError.message || 'No se pudo iniciar el pago.',
          });
        }
      } finally {
        if (!cancelled) {
          setLoadingCheckout(false);
        }
      }
    }

    loadCheckout();

    return () => {
      cancelled = true;
    };
  }, [isLoading, requestedPlan, router, toast, user, userProfile?.activeCompanyId, userProfile?.plan]);

  useEffect(() => {
    if (!checkout) return;

    window.wpwlOptions = {
      onReady: () => {
        const paymentForm = document.querySelector('form.wpwl-form-card');
        const payButton = paymentForm?.querySelector('.wpwl-button');

        if (!paymentForm || !payButton || paymentForm.querySelector('[data-datafast-verified]')) {
          return;
        }

        const wrapper = document.createElement('div');
        wrapper.dataset.datafastVerified = 'true';
        wrapper.className = 'my-4';

        const image = document.createElement('img');
        image.src = 'https://www.datafast.com.ec/images/verified.png';
        image.alt = 'Powered by Datafast';
        image.style.display = 'block';
        image.style.margin = '0 auto';
        image.style.width = '100%';

        wrapper.appendChild(image);
        payButton.before(wrapper);
      },
      style: 'card',
      locale: 'es',
      labels: {
        cvv: 'CVV',
        cardHolder: 'Nombre (igual que en la tarjeta)',
      },
    };

    const validationScript = document.createElement('script');
    validationScript.src = 'https://www.datafast.com.ec/js/dfAdditionalValidations1.js';
    validationScript.async = true;
    validationScript.dataset.datafastScript = 'validations';

    const widgetScript = document.createElement('script');
    widgetScript.src = checkout.widgetUrl;
    widgetScript.async = true;
    widgetScript.dataset.datafastScript = 'widget';

    document.body.appendChild(validationScript);
    document.body.appendChild(widgetScript);

    return () => {
      document
        .querySelectorAll('script[data-datafast-script]')
        .forEach((script) => script.parentElement?.removeChild(script));
    };
  }, [checkout]);

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-4xl">
        <Button asChild variant="outline" className="mb-5">
          <Link href="/pricing">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Volver a planes
          </Link>
        </Button>

        <div className="mb-6 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-700 to-blue-950 p-6 text-white shadow-sm">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-sm font-medium uppercase tracking-wide text-blue-100">
                {DATAFAST_PRODUCCION ? 'Pago seguro con Datafast' : 'Datafast prueba'}
              </p>
              <h1 className="text-3xl font-bold">Pago con tarjeta</h1>
              <p className="mt-2 max-w-2xl text-sm text-blue-50">
                {DATAFAST_PRODUCCION
                  ? 'Los datos de tu tarjeta los recibe directamente Datafast en un formulario certificado PCI DSS; ContabFlow no los almacena.'
                  : 'Checkout de pruebas con widget PCI DSS. Las credenciales se leen solo desde variables de entorno del servidor.'}
              </p>
            </div>
            <ShieldCheck className="h-12 w-12 text-blue-100" />
          </div>
        </div>

        {loadingCheckout ? (
          <Card>
            <CardContent className="flex min-h-[320px] items-center justify-center">
              <div className="text-center">
                <Loader2 className="mx-auto mb-4 h-8 w-8 animate-spin text-blue-600" />
                <p className="font-medium">Generando checkout Datafast...</p>
              </div>
            </CardContent>
          </Card>
        ) : error ? (
          <Alert variant="destructive">
            <AlertTitle>No se pudo iniciar Datafast</AlertTitle>
            <AlertDescription>
              <p>{error}</p>
              {diagnostics ? (
                <div className="mt-4 rounded-md border border-red-200 bg-white p-3 text-xs text-red-900">
                  <p className="mb-2 font-semibold">Diagnostico Datafast leido por ContabFlow</p>
                  <div className="grid gap-1 sm:grid-cols-2">
                    <p>Base URL: {diagnostics.baseUrl || 'No definida'}</p>
                    <p>
                      Fase / ambiente: {diagnostics.phase || 'N/D'} / {diagnostics.environment || 'N/D'}
                    </p>
                    <p>EntityId final: {diagnostics.entityIdLast6 || 'No definido'}</p>
                    <p>
                      Token final: {diagnostics.tokenLast6 || 'No definido'} ({diagnostics.tokenLength || 0} caracteres)
                    </p>
                    <p>Fuente token: {diagnostics.authSource || 'No definida'}</p>
                    <p>
                      Formato / moneda: {diagnostics.authFormat || 'N/D'} / {diagnostics.currency || 'N/D'}
                    </p>
                  </div>
                  {diagnostics.missing && diagnostics.missing.length > 0 ? (
                    <p className="mt-2 font-medium">Faltan: {diagnostics.missing.join(', ')}</p>
                  ) : null}
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : checkout ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <CardTitle>Formulario seguro Datafast</CardTitle>
                    <CardDescription>
                      {DATAFAST_PRODUCCION
                        ? 'Ingresa los datos de tu tarjeta. El formulario vence pasados unos minutos; si pasa, vuelve a abrirlo.'
                        : 'Usa una tarjeta de prueba. El checkout vence según la ventana definida por Datafast.'}
                    </CardDescription>
                  </div>
                  {!DATAFAST_PRODUCCION && <Badge className="bg-blue-600">Pruebas</Badge>}
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-lg border bg-white p-3 sm:p-4">
                  <form
                    action={checkout.shopperResultUrl}
                    className="paymentWidgets"
                    data-brands="VISA MASTER DINERS DISCOVER AMEX"
                  />
                </div>
                <div className="mt-4 break-words rounded-md bg-slate-50 p-3 text-xs text-slate-600">
                  Al continuar aceptas las condiciones comerciales de ContabFlow. Revisa{' '}
                  <Link href="/terminos" className="font-medium text-blue-700 hover:underline">
                    terminos
                  </Link>
                  ,{' '}
                  <Link href="/privacidad" className="font-medium text-blue-700 hover:underline">
                    privacidad
                  </Link>
                  ,{' '}
                  <Link href="/politicas-envio-entrega" className="font-medium text-blue-700 hover:underline">
                    entrega digital
                  </Link>
                  ,{' '}
                  <Link href="/politicas-reembolso" className="font-medium text-blue-700 hover:underline">
                    reembolsos
                  </Link>{' '}
                  y{' '}
                  <Link href="/contacto" className="font-medium text-blue-700 hover:underline">
                    contacto
                  </Link>
                  .
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-blue-600" />
                  <CardTitle className="text-xl">Resumen</CardTitle>
                </div>
                <CardDescription>Plan y valores enviados a Datafast.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Plan</span>
                  <span className="font-semibold">{checkout.requestedPlanName}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Base 0%</span>
                  <span>{formatMoney(checkout.taxes.base0)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Base IVA</span>
                  <span>{formatMoney(checkout.taxes.baseImp)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">IVA</span>
                  <span>{formatMoney(checkout.taxes.iva)}</span>
                </div>
                <div className="border-t pt-3">
                  <div className="flex justify-between gap-4 text-base">
                    <span className="font-semibold">Total</span>
                    <span className="font-bold text-blue-700">{formatMoney(checkout.amount)}</span>
                  </div>
                </div>
                <div className="rounded-md bg-blue-50 p-3 text-xs text-blue-800">
                  Transacción: {checkout.merchantTransactionId}
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </div>
  );
}
