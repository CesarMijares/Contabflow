'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { ArrowLeft, Landmark, Loader2, Receipt, ShieldCheck, Upload } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { storage } from '@/firebase/init';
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
    bank: string;
    accountNumber: string;
    beneficiary: string;
    accountType: string;
  }>;
};

export default function ManualPaymentPage() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<ManualPaymentResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    requestedPlan: 'basic',
    paymentMethod: 'TRANSFERENCIA' as BillingPaymentMethod,
    bankName: '',
    destinationAccount: '',
    amount: BILLING_PLANS.basic.monthlyPrice.toFixed(2),
    paymentDate: new Date().toISOString().slice(0, 10),
    referenceNumber: '',
    payerName: userProfile?.name || '',
    payerDocument: '',
    notes: '',
  });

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

  const selectedBank = useMemo(
    () => data?.bankAccounts.find((item) => item.bank === form.bankName) ?? null,
    [data?.bankAccounts, form.bankName]
  );

  const handlePlanChange = (plan: string) => {
    setForm((current) => ({
      ...current,
      requestedPlan: plan,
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
    if (!user || !userProfile?.activeCompanyId) return;

    setIsSaving(true);
    try {
      let proofUrl = '';
      let proofStoragePath = '';

      if (proofFile) {
        proofStoragePath = `manual-payments/${userProfile.activeCompanyId}/${Date.now()}-${proofFile.name}`;
        const storageRef = ref(storage, proofStoragePath);
        await uploadBytes(storageRef, proofFile, {
          contentType: proofFile.type || undefined,
        });
        proofUrl = await getDownloadURL(storageRef);
      }

      const token = await user.getIdToken();
      const response = await fetch('/api/billing/manual-payment-requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: userProfile.activeCompanyId,
          currentPlan: userProfile.plan || 'trial',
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

  return (
    <div className="min-h-screen bg-background p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Pago manual de plan</h1>
            <p className="text-muted-foreground">
              Reporta depósitos o transferencias para activar el plan desde la fecha de validación.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/pricing">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a planes
            </Link>
          </Button>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.3fr_0.9fr]">
          <Card>
            <CardHeader>
              <CardTitle>Solicitud de depósito o transferencia</CardTitle>
              <CardDescription>
                Registra lo que pagaste, adjunta el comprobante y envíalo a revisión.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Plan solicitado</Label>
                  <Select value={form.requestedPlan} onValueChange={handlePlanChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona un plan" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="basic">Básico</SelectItem>
                      <SelectItem value="pro">Profesional</SelectItem>
                      <SelectItem value="enterprise">Empresarial</SelectItem>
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
                  <Select value={form.bankName} onValueChange={handleBankChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona banco" />
                    </SelectTrigger>
                    <SelectContent>
                      {data?.bankAccounts.map((account) => (
                        <SelectItem key={account.bank} value={account.bank}>
                          {account.bank}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Cuenta destino</Label>
                  <Input value={form.destinationAccount} readOnly />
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
                    onChange={(event) =>
                      setForm((current) => ({ ...current, referenceNumber: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Depositante</Label>
                  <Input
                    value={form.payerName}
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
                    onChange={(event) =>
                      setForm((current) => ({ ...current, payerDocument: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Comprobante</Label>
                  <Input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(event) => setProofFile(event.target.files?.[0] || null)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Notas</Label>
                <Textarea
                  value={form.notes}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  placeholder="Detalles adicionales para validación manual"
                />
              </div>

              <Button onClick={() => void handleSubmit()} disabled={isSaving || isLoading}>
                {isSaving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="mr-2 h-4 w-4" />
                )}
                Enviar a revisión
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-6">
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
                ) : (
                  data?.bankAccounts.map((account) => (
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
                  Vigencia del plan
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground">
                <p>
                  La vigencia empieza desde la aprobación administrativa del pago, no desde el momento en que el cliente lo reporta.
                </p>
                <div className="rounded-lg bg-muted p-3">
                  <p className="font-medium text-foreground">
                    {BILLING_PLANS[form.requestedPlan as keyof typeof BILLING_PLANS].name}
                  </p>
                  <p>
                    {BILLING_PLANS[form.requestedPlan as keyof typeof BILLING_PLANS].validityDays} días de vigencia por ciclo.
                  </p>
                  <p>
                    Valor referencial: $
                    {BILLING_PLANS[form.requestedPlan as keyof typeof BILLING_PLANS].monthlyPrice.toFixed(2)}
                  </p>
                </div>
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
