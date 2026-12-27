'use client';

import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, Copy, Landmark, Loader2, Receipt, ShieldCheck, Upload } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { BILLING_PLANS, BillingPaymentMethod } from '@/lib/billing';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

type ManualPaymentResponse = {
  requests: Array<Record<string, any>>;
  bankAccounts: Array<{
    id?: string;
    bank: string;
    accountNumber: string;
    beneficiary: string;
    accountType: string;
    isActive?: boolean;
  }>;
};

type PlanId = 'trial' | 'basic' | 'pro' | 'enterprise';
type UpgradePlanSelection = PlanId | '';

const PLAN_ORDER: PlanId[] = ['trial', 'basic', 'pro', 'enterprise'];

function getPlanIndex(plan: string | null | undefined) {
  const normalized = String(plan || 'trial').toLowerCase() as PlanId;
  const index = PLAN_ORDER.indexOf(normalized);
  return index >= 0 ? index : 0;
}

export default function ManualPaymentPage() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<ManualPaymentResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);

  const currentPlan = (userProfile?.plan || 'trial').toLowerCase() as PlanId;
  const currentPlanIndex = getPlanIndex(currentPlan);
  const upgradePlans = useMemo(
    () =>
      PLAN_ORDER.filter((plan) => getPlanIndex(plan) > currentPlanIndex).map((plan) => ({
        id: plan,
        ...BILLING_PLANS[plan],
      })),
    [currentPlanIndex]
  );
  const nextUpgradePlan = upgradePlans[0] || null;

  const [form, setForm] = useState({
    requestedPlan: (nextUpgradePlan?.id || '') as UpgradePlanSelection,
    paymentMethod: 'TRANSFERENCIA' as BillingPaymentMethod,
    bankName: '',
    destinationAccount: '',
    amount: nextUpgradePlan ? BILLING_PLANS[nextUpgradePlan.id].monthlyPrice.toFixed(2) : '0.00',
    paymentDate: hoyEcuador(),
    referenceNumber: '',
    payerName: userProfile?.name || '',
    payerDocument: '',
    notes: '',
  });

  useEffect(() => {
    setForm((current) => ({
      ...current,
      requestedPlan: (nextUpgradePlan?.id || '') as UpgradePlanSelection,
      amount: nextUpgradePlan ? BILLING_PLANS[nextUpgradePlan.id].monthlyPrice.toFixed(2) : '0.00',
      payerName: userProfile?.name || current.payerName,
    }));
  }, [nextUpgradePlan, userProfile?.name]);

  useEffect(() => {
    const load = async () => {
      if (!user) return;

      setIsLoading(true);
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/billing/manual-payment-requests', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'No se pudo cargar el formulario.');
        setData(result);
      } catch (error: any) {
        toast({
          variant: 'destructive',
          title: 'No se pudo cargar el flujo manual',
          description: error.message || 'Intenta nuevamente.',
        });
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, [toast, user]);

  const selectedPlan = form.requestedPlan
    ? BILLING_PLANS[form.requestedPlan]
    : null;
  const availableBankAccounts = useMemo(
    () => (data?.bankAccounts || []).filter((item) => item.isActive !== false),
    [data?.bankAccounts]
  );
  const selectedBank =
    availableBankAccounts.find((item) => item.bank === form.bankName) || null;

  useEffect(() => {
    if (!availableBankAccounts.length) return;

    const firstAccount = availableBankAccounts[0];
    setForm((current) => {
      const stillExists = availableBankAccounts.some(
        (account) =>
          account.bank === current.bankName &&
          account.accountNumber === current.destinationAccount
      );

      if (stillExists) {
        return current;
      }

      return {
        ...current,
        bankName: firstAccount.bank,
        destinationAccount: firstAccount.accountNumber,
      };
    });
  }, [availableBankAccounts]);

  const handlePlanChange = (plan: string) => {
    setForm((current) => ({
      ...current,
      requestedPlan: plan as UpgradePlanSelection,
      amount: BILLING_PLANS[plan as keyof typeof BILLING_PLANS].monthlyPrice.toFixed(2),
    }));
  };

  const handleBankChange = (bankName: string) => {
    const bank = data?.bankAccounts.find((item) => item.bank === bankName);
    setForm((current) => ({
      ...current,
      bankName,
      destinationAccount: bank?.accountNumber || '',
    }));
  };

  const handleSubmit = async () => {
    if (!user || !userProfile?.activeCompanyId || !form.requestedPlan) return;

    if (!upgradePlans.some((plan) => plan.id === form.requestedPlan)) {
      toast({
        variant: 'destructive',
        title: 'Plan no permitido',
        description: 'Solo puedes reportar pagos para un plan superior al actual.',
      });
      return;
    }

    setIsSaving(true);
    try {
      let proofUrl = '';
      let proofStoragePath = '';
      const token = await user.getIdToken();

      if (proofFile) {
        const uploadForm = new FormData();
        uploadForm.append('file', proofFile);
        uploadForm.append('companyId', userProfile.activeCompanyId);
        uploadForm.append('scope', 'billing-proof');

        const uploadResponse = await fetch('/api/blob/upload', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: uploadForm,
        });
        const uploadResult = await uploadResponse.json();
        if (!uploadResponse.ok) {
          throw new Error(uploadResult.error || 'No se pudo cargar el comprobante.');
        }

        proofStoragePath = uploadResult.pathname || '';
        proofUrl = uploadResult.downloadPath || '';
      }

      const response = await fetch('/api/billing/manual-payment-requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: userProfile.activeCompanyId,
          currentPlan,
          ...form,
          amount: Number(form.amount),
          proofUrl,
          proofStoragePath,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo registrar el pago manual.');
      }

      toast({
        title: 'Pago reportado',
        description: 'La solicitud quedó enviada a revisión administrativa.',
      });

      setForm((current) => ({
        ...current,
        referenceNumber: '',
        payerDocument: '',
        notes: '',
      }));
      setProofFile(null);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo registrar la solicitud',
        description: error.message || 'Intenta nuevamente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const copyAccountNumber = async () => {
    if (!form.destinationAccount) return;

    try {
      await navigator.clipboard.writeText(form.destinationAccount);
      toast({
        title: 'Cuenta copiada',
        description: 'El número de cuenta quedó copiado al portapapeles.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'No se pudo copiar',
        description: 'Copia manualmente el número de cuenta.',
      });
    }
  };

  return (
    <div className="min-h-screen bg-background p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Pago manual de plan</h1>
            <p className="text-muted-foreground">
              Aquí solo puedes solicitar upgrades. No se muestran planes inferiores al actual.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/pricing">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a planes
            </Link>
          </Button>
        </div>

        <div className="rounded-lg border bg-gradient-to-r from-blue-600 to-violet-600 p-5 text-white">
          <p className="text-sm font-medium uppercase tracking-wide text-white/80">Ruta de upgrade</p>
          <h2 className="text-2xl font-semibold">
            {nextUpgradePlan
              ? `Actualiza al siguiente nivel: ${nextUpgradePlan.name}`
              : 'Ya estás en el plan más alto disponible'}
          </h2>
          <p className="mt-1 text-sm text-white/90">
            {nextUpgradePlan
              ? 'Te mostramos únicamente planes que representan una mejora real sobre tu nivel actual.'
              : 'No hay upgrades manuales disponibles desde esta cuenta.'}
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.3fr_0.9fr]">
          <Card>
            <CardHeader>
              <CardTitle>Solicitud de depósito o transferencia</CardTitle>
              <CardDescription>
                Registra tu pago manual para subir a un plan superior y envíalo a revisión.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Plan solicitado</Label>
                  <Select
                    value={form.requestedPlan}
                    onValueChange={handlePlanChange}
                    disabled={upgradePlans.length === 0}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona un plan superior" />
                    </SelectTrigger>
                    <SelectContent>
                      {upgradePlans.map((plan) => (
                        <SelectItem key={plan.id} value={plan.id}>
                          {plan.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Método de pago</Label>
                  <Select
                    value={form.paymentMethod}
                    onValueChange={(value) =>
                      setForm((current) => ({
                        ...current,
                        paymentMethod: value as BillingPaymentMethod,
                      }))
                    }
                    disabled={upgradePlans.length === 0}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona método" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TRANSFERENCIA">Transferencia</SelectItem>
                      <SelectItem value="DEPOSITO">Depósito</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Banco destino</Label>
                  <Select
                    value={form.bankName}
                    onValueChange={handleBankChange}
                    disabled={upgradePlans.length === 0 || !availableBankAccounts.length}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona banco" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableBankAccounts.map((account) => (
                        <SelectItem key={account.bank} value={account.bank}>
                          {account.bank}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedBank ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                        Cuenta recomendada
                      </span>
                    </div>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label>Cuenta destino</Label>
                  <div className="flex gap-2">
                    <Input value={form.destinationAccount} readOnly />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => void copyAccountNumber()}
                      disabled={!form.destinationAccount}
                      aria-label="Copiar número de cuenta"
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                  {selectedBank ? (
                    <div className="rounded-md border bg-muted/40 px-3 py-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Beneficiario
                      </p>
                      <p className="text-sm font-medium">{selectedBank.beneficiary}</p>
                      <p className="text-xs text-muted-foreground">{selectedBank.accountType}</p>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Monto reportado</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.amount}
                    disabled={upgradePlans.length === 0}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, amount: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Fecha del pago</Label>
                  <Input
                    type="date"
                    value={form.paymentDate}
                    disabled={upgradePlans.length === 0}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, paymentDate: event.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Referencia / número de comprobante</Label>
                  <Input
                    value={form.referenceNumber}
                    disabled={upgradePlans.length === 0}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, referenceNumber: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Depositante</Label>
                  <Input
                    value={form.payerName}
                    disabled={upgradePlans.length === 0}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, payerName: event.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Documento del depositante</Label>
                  <Input
                    value={form.payerDocument}
                    disabled={upgradePlans.length === 0}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, payerDocument: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Comprobante</Label>
                  <Input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    disabled={upgradePlans.length === 0}
                    onChange={(event) => setProofFile(event.target.files?.[0] || null)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Notas</Label>
                <Textarea
                  value={form.notes}
                  disabled={upgradePlans.length === 0}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  placeholder="Detalles adicionales para validación manual"
                />
              </div>

              <Button
                onClick={() => void handleSubmit()}
                disabled={isSaving || isLoading || upgradePlans.length === 0}
              >
                {isSaving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="mr-2 h-4 w-4" />
                )}
                {upgradePlans.length === 0 ? 'Sin upgrades disponibles' : 'Enviar a revisión'}
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ArrowUpRight className="h-5 w-5" />
                  Ruta de mejora
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="rounded-lg border p-3">
                  <p className="text-sm text-muted-foreground">Plan actual</p>
                  <p className="font-medium">{BILLING_PLANS[currentPlan].name}</p>
                </div>
                {upgradePlans.length > 0 ? (
                  upgradePlans.map((plan, index) => (
                    <div
                      key={plan.id}
                      className={`rounded-lg border p-3 ${index === 0 ? 'border-violet-500 bg-violet-50' : ''}`}
                    >
                      <p className="text-sm text-muted-foreground">
                        {index === 0 ? 'Siguiente nivel' : 'Nivel superior disponible'}
                      </p>
                      <p className="font-medium">{plan.name}</p>
                      <p className="text-sm text-muted-foreground">${plan.monthlyPrice.toFixed(2)} / mes</p>
                    </div>
                  ))
                ) : (
                  <div className="rounded-lg border border-emerald-500 bg-emerald-50 p-3">
                    <p className="font-medium text-emerald-700">Ya estás en el plan más alto</p>
                    <p className="text-sm text-emerald-700">
                      No hay planes superiores para solicitar desde este formulario.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Landmark className="h-5 w-5" />
                  Cuentas autorizadas
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {isLoading ? (
                  <div className="text-sm text-muted-foreground">Cargando cuentas...</div>
                ) : !availableBankAccounts.length ? (
                  <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                    No hay cuentas bancarias configuradas. Regístralas en el panel administrativo.
                  </div>
                ) : (
                  availableBankAccounts.map((account) => (
                    <div key={`${account.bank}-${account.accountNumber}`} className="rounded-lg border p-3">
                      <p className="font-medium">{account.bank}</p>
                      <p className="text-sm text-muted-foreground">
                        {account.accountType} · {account.accountNumber}
                      </p>
                      <p className="text-sm text-muted-foreground">{account.beneficiary}</p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5" />
                  Vigencia del upgrade
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Revisamos y aprobamos tu pago en máximo 4 horas hábiles. La vigencia empieza desde la aprobación administrativa del pago, no desde el momento en que lo reportas.
                </p>
                {selectedPlan ? (
                  <div className="rounded-lg bg-muted p-3">
                    <p className="font-medium text-foreground">{selectedPlan.name}</p>
                    <p>{selectedPlan.validityDays} días de vigencia por ciclo.</p>
                    <p>Valor referencial: ${selectedPlan.monthlyPrice.toFixed(2)}</p>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Receipt className="h-5 w-5" />
                  Historial reciente
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {data?.requests?.length ? (
                  data.requests.map((item) => (
                    <div key={String(item.id)} className="rounded-lg border p-3 text-sm">
                      <div className="flex items-center justify-between">
                        <p className="font-medium">{item.requestedPlanName}</p>
                        <span className="text-xs uppercase text-muted-foreground">{item.status}</span>
                      </div>
                      <p className="text-muted-foreground">{item.referenceNumber}</p>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">Aún no has reportado pagos manuales.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}



