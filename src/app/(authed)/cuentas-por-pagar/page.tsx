'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarDays,
  ExternalLink,
  HandCoins,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { format } from 'date-fns';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MoneyAccountField, SIN_CUENTAS, type CuentasDinero } from '@/components/money/money-account-field';
import { cuentaSugerida } from '@/lib/money-accounts';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { evaluateAccess } from '@/lib/access-control';

type Purchase = {
  id: string;
  proveedorId?: string;
  proveedorNombre?: string;
  proveedorRuc?: string;
  fecha?: string;
  fechaVencimiento?: string | null;
  esApertura?: boolean;
  numeroDocumento?: string | null;
  formaPago?: string | null;
  estado?: string;
  total?: number;
  pagosTotal?: number;
  retencionesTotal?: number;
  retencionNumero?: string | null;
  saldoPendiente?: number;
  journalEntryId?: string | null;
};

type Account = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type PaymentForm = {
  date: string;
  payments: PaymentLine[];
};

type PaymentMethod = 'efectivo' | 'transferencia' | 'tarjeta_debito' | 'tarjeta_credito' | 'duna_pichincha';

type PaymentLine = {
  id: string;
  amount: string;
  method: PaymentMethod;
  reference: string;
  /** Cuenta de donde sale; vacía = la sugerida. */
  cuentaId: string;
};

const paymentMethodOptions: Array<{ value: PaymentMethod; label: string; accountKind: 'cash' | 'bank' }> = [
  { value: 'transferencia', label: 'Transferencia / banco', accountKind: 'bank' },
  { value: 'efectivo', label: 'Efectivo / caja', accountKind: 'cash' },
  { value: 'tarjeta_debito', label: 'Tarjeta de débito', accountKind: 'bank' },
  { value: 'tarjeta_credito', label: 'Tarjeta de crédito', accountKind: 'bank' },
  { value: 'duna_pichincha', label: 'Duna Banco Pichincha', accountKind: 'bank' },
];

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numberValue(value));

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const purchaseBalance = (purchase: Purchase) => {
  const explicitBalance = purchase.saldoPendiente;
  if (explicitBalance != null) return Math.max(roundMoney(explicitBalance), 0);
  return Math.max(
    roundMoney(numberValue(purchase.total) - numberValue(purchase.pagosTotal) - numberValue(purchase.retencionesTotal)),
    0
  );
};

const createPaymentLine = (amount = ''): PaymentLine => ({
  id: crypto.randomUUID(),
  amount,
  method: 'transferencia',
  reference: '',
  cuentaId: '',
});

const paymentLinesTotal = (payments: Array<{ amount: string | number }>) =>
  payments.reduce((sum, payment) => sum + numberValue(payment.amount), 0);

const projectedPurchaseBalance = (purchase: Purchase | null, amountValue: number) => {
  if (!purchase) return 0;
  return Math.max(purchaseBalance(purchase) - amountValue, 0);
};

const pickAccount = (
  accounts: Account[],
  matcher: (account: Account) => boolean,
  fallbackType?: string
) => {
  const activeAccounts = accounts.filter(
    (account) => account.isActive && account.acceptsEntries !== false
  );
  const directMatch = activeAccounts.find(matcher);
  if (directMatch) return directMatch;
  if (!fallbackType) return null;
  return activeAccounts.find((account) => account.type === fallbackType) ?? null;
};

export default function CuentasPorPagarPage() {
  const { userProfile, user } = useAuth();
  const companyId = userProfile?.activeCompanyId;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [cuentasDinero, setCuentasDinero] = useState<CuentasDinero>(SIN_CUENTAS);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState('');
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null);
  const [paymentForm, setPaymentForm] = useState<PaymentForm>({
    date: format(new Date(), 'yyyy-MM-dd'),
    payments: [createPaymentLine()],
  });

  const access = useMemo(
    () =>
      evaluateAccess('/cuentas-por-pagar', {
        role: userProfile?.role,
        plan: userProfile?.plan,
        subscriptionStatus: userProfile?.subscriptionStatus,
        companyStatus: userProfile?.status,
        planExpiresAt: userProfile?.planExpiresAt,
      }),
    [userProfile?.plan, userProfile?.planExpiresAt, userProfile?.role, userProfile?.status, userProfile?.subscriptionStatus]
  );

  const loadData = useCallback(async () => {
    if (!companyId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (!user) {
        setPurchases([]);
        setAccounts([]);
        return;
      }

      const token = await user.getIdToken();
      const response = await fetch(`/api/accounts-payable/list?companyId=${encodeURIComponent(companyId)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar cuentas por pagar.');
      }

      setPurchases((result?.purchases ?? []) as Purchase[]);
      setAccounts((result?.accounts ?? []) as Account[]);
      setCuentasDinero(result?.cuentasDinero ?? SIN_CUENTAS);
    } finally {
      setLoading(false);
    }
  }, [companyId, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const payablePurchases = useMemo(() => {
    const term = normalize(search.trim());

    return purchases
      .filter((purchase) => {
        const status = normalize(purchase.estado ?? '');
        const method = normalize(purchase.formaPago ?? '');
        const balance = purchaseBalance(purchase);

        if (status.includes('anulad')) return false;
        if (!method.includes('credito') && balance <= 0.009) return false;
        if (balance <= 0.009) return false;

        if (!term) return true;

        return (
          normalize(purchase.proveedorNombre ?? '').includes(term) ||
          normalize(purchase.proveedorRuc ?? '').includes(term) ||
          normalize(purchase.numeroDocumento ?? '').includes(term)
        );
      })
      .sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''));
  }, [purchases, search]);

  const totals = useMemo(
    () => ({
      documents: payablePurchases.length,
      pending: payablePurchases.reduce((sum, purchase) => sum + purchaseBalance(purchase), 0),
      paid: purchases.reduce((sum, purchase) => sum + numberValue(purchase.pagosTotal), 0),
    }),
    [payablePurchases, purchases]
  );

  const openPaymentDialog = (purchase: Purchase) => {
    const balance = purchaseBalance(purchase);
    setSelectedPurchase(purchase);
    setPaymentForm({
      date: format(new Date(), 'yyyy-MM-dd'),
      payments: [createPaymentLine(balance.toFixed(2))],
    });
  };

  const reconcilePayables = async () => {
    if (!companyId || !user) return;

    if (!access.allowed) {
      alert(access.reason || 'No tienes acceso para sincronizar cuentas por pagar.');
      return;
    }

    setReconciling(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/accounts-payable/reconcile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo sincronizar cuentas por pagar.');
      }

      alert(result?.message || 'Cuentas por pagar sincronizadas.');
      await loadData();
    } catch (error: any) {
      alert(error.message || 'No se pudo sincronizar cuentas por pagar.');
    } finally {
      setReconciling(false);
    }
  };

  const paymentTotal = useMemo(() => paymentLinesTotal(paymentForm.payments), [paymentForm.payments]);

  const addPaymentLine = () => {
    setPaymentForm((current) => ({
      ...current,
      payments: [...current.payments, createPaymentLine()],
    }));
  };

  const updatePaymentLine = (id: string, patch: Partial<Omit<PaymentLine, 'id'>>) => {
    setPaymentForm((current) => ({
      ...current,
      payments: current.payments.map((payment) =>
        payment.id === id ? { ...payment, ...patch } : payment
      ),
    }));
  };

  const removePaymentLine = (id: string) => {
    setPaymentForm((current) => ({
      ...current,
      payments:
        current.payments.length > 1
          ? current.payments.filter((payment) => payment.id !== id)
          : current.payments,
    }));
  };

  const registerPayment = async () => {
    if (!companyId || !user || !selectedPurchase) return;

    if (!access.allowed) {
      alert(access.reason || 'No tienes acceso para registrar pagos.');
      return;
    }

    const payments = paymentForm.payments
      .map((payment) => ({
        method: payment.method,
        amount: numberValue(payment.amount),
        reference: payment.reference.trim(),
        cuentaId: payment.cuentaId,
      }))
      .filter((payment) => payment.amount > 0);
    const amount = paymentLinesTotal(payments);
    const balance = purchaseBalance(selectedPurchase);

    if (amount <= 0 || amount > balance) {
      alert('El pago debe ser mayor a cero y no puede superar el saldo pendiente.');
      return;
    }

    if (payments.length === 0) {
      alert('Agrega al menos una forma de pago con monto mayor a cero.');
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/accounts-payable/pay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          compraId: selectedPurchase.id,
          amount,
          date: paymentForm.date,
          payments,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo registrar el pago.');
      }

      /*
       * La API crea el asiento, registra payments_payable, actualiza la compra
       * y deja auditoria en una operacion de servidor.
       */
      void result;
      setSelectedPurchase(null);
      await loadData();
    } catch (error: any) {
      alert(error.message || 'No se pudo registrar el pago.');
    } finally {
      setSaving(false);
    }
  };

  const previewAccountsOk = useMemo(() => {
    const accountsPayable = pickAccount(
      accounts,
      (account) => {
        const name = normalize(account.name);
        return name.includes('cuentas por pagar') || name.includes('proveedores');
      },
      'LIABILITY'
    );
    return Boolean(
      accountsPayable &&
        paymentForm.payments.every((payment) => cuentaSugerida(cuentasDinero.opciones, cuentasDinero.usos, 'proveedores', payment.method))
    );
  }, [accounts, cuentasDinero, paymentForm.payments]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Cuentas por Pagar
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona saldos pendientes y pagos a proveedores.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          className="rounded-[3px]"
          disabled={loading || reconciling || !access.allowed}
          onClick={() => void reconcilePayables()}
        >
          {reconciling ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Sincronizar saldos
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          {!access.allowed && (
            <Alert className="border-amber-200 bg-amber-50 text-amber-900">
              <Lock className="h-4 w-4 text-amber-700" />
              <AlertTitle>Módulo bloqueado</AlertTitle>
              <AlertDescription>
                {access.reason || 'Tu rol o plan actual no permite operar cuentas por pagar.'}
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <MetricCard label="Documentos pendientes" value={loading ? null : String(totals.documents)} />
            <MetricCard label="Saldo por pagar" value={loading ? null : formatCurrency(totals.pending)} danger />
            <MetricCard label="Pagado registrado" value={loading ? null : formatCurrency(totals.paid)} />
          </div>

          <Card className="overflow-hidden border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <CardTitle>Obligaciones con proveedores</CardTitle>
                  <CardDescription>
                    Solo se muestran compras a crédito con saldo pendiente.
                  </CardDescription>
                </div>
                <div className="relative w-full max-w-md">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar proveedor, RUC o factura..."
                    className="pl-9"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : payablePurchases.length === 0 ? (
                <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                  No hay cuentas por pagar pendientes.
                </div>
              ) : (
                <div className="overflow-hidden rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Proveedor</TableHead>
                        <TableHead>Factura</TableHead>
                        <TableHead>Fecha</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">Pagado</TableHead>
                        <TableHead className="text-right">Saldo</TableHead>
                        <TableHead className="w-[210px] text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {payablePurchases.map((purchase) => (
                        <TableRow key={purchase.id}>
                          <TableCell>
                            <p className="font-medium">{purchase.proveedorNombre || 'Proveedor sin nombre'}</p>
                            <p className="text-xs text-muted-foreground">{purchase.proveedorRuc || 'Sin RUC'}</p>
                            {purchase.proveedorId && (
                              <Link
                                href={`/proveedores/editar/${purchase.proveedorId}`}
                                className="text-xs text-primary hover:underline"
                              >
                                Ver proveedor
                              </Link>
                            )}
                          </TableCell>
                          <TableCell>
                            {purchase.numeroDocumento || 'Sin número'}
                            {purchase.esApertura && <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">Apertura</span>}
                          </TableCell>
                          <TableCell>
                            {purchase.fecha || 'Sin fecha'}
                            {purchase.fechaVencimiento && <p className="text-xs text-muted-foreground">Vence {purchase.fechaVencimiento}</p>}
                          </TableCell>
                          <TableCell className="text-right">{formatCurrency(purchase.total)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(purchase.pagosTotal)}</TableCell>
                          <TableCell className="text-right font-semibold text-red-600">
                            {formatCurrency(purchaseBalance(purchase))}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              {!purchase.esApertura && (
                                <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                  <Link href={`/compras/${purchase.id}`}>
                                    <ExternalLink className="mr-2 h-4 w-4" />
                                    Ficha
                                  </Link>
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                                disabled={!access.allowed}
                                onClick={() => openPaymentDialog(purchase)}
                              >
                                <HandCoins className="mr-2 h-4 w-4" />
                                Pagar
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>

      <Dialog open={Boolean(selectedPurchase)} onOpenChange={(open) => !open && setSelectedPurchase(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar pago a proveedor</DialogTitle>
            <DialogDescription>
              El pago genera asiento automático contra caja o bancos.
            </DialogDescription>
          </DialogHeader>

          {selectedPurchase && (
            <div className="space-y-4">
              <Alert
                className={
                  projectedPurchaseBalance(selectedPurchase, paymentTotal) <= 0.01
                    ? 'border-green-200 bg-green-50 text-green-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }
              >
                <AlertTriangle
                  className={`h-4 w-4 ${
                    projectedPurchaseBalance(selectedPurchase, paymentTotal) <= 0.01
                      ? 'text-green-700'
                      : 'text-red-700'
                  }`}
                />
                <AlertTitle>
                  {projectedPurchaseBalance(selectedPurchase, paymentTotal) <= 0.01
                    ? 'Saldo quedará pagado'
                    : 'Saldo pendiente'}
                </AlertTitle>
                <AlertDescription>
                  {selectedPurchase.proveedorNombre || 'Proveedor'} debe recibir hasta {formatCurrency(purchaseBalance(selectedPurchase))}.
                  {' '}Total ingresado: {formatCurrency(paymentTotal)}. Saldo luego del pago: {formatCurrency(projectedPurchaseBalance(selectedPurchase, paymentTotal))}.
                </AlertDescription>
              </Alert>

              <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
                <div className="space-y-2">
                  <Label>Fecha de pago</Label>
                  <div className="relative">
                    <CalendarDays className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="date"
                      value={paymentForm.date}
                      onChange={(event) => setPaymentForm((current) => ({ ...current, date: event.target.value }))}
                      className="pl-9"
                    />
                  </div>
                </div>
                <div className="space-y-2 rounded-md border bg-muted/40 px-3 py-2">
                  <p className="text-xs text-muted-foreground">Total a registrar</p>
                  <p className="text-lg font-semibold">{formatCurrency(paymentTotal)}</p>
                </div>
              </div>

              <div className="space-y-3 rounded-md border p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">Formas de pago</p>
                    <p className="text-xs text-muted-foreground">
                      Puedes registrar pago parcial o combinar efectivo, banco, tarjetas y Duna.
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="rounded-[3px]" onClick={addPaymentLine}>
                    <Plus className="mr-2 h-4 w-4" />
                    Agregar
                  </Button>
                </div>

                <div className="space-y-3">
                  {paymentForm.payments.map((payment, index) => (
                    <div key={payment.id} className="grid gap-3 rounded-md bg-background p-3 sm:grid-cols-[120px_1fr_1fr_36px]">
                      <div className="space-y-1">
                        <Label>Monto</Label>
                        <Input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={payment.amount}
                          onChange={(event) => updatePaymentLine(payment.id, { amount: event.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Forma</Label>
                        <Select
                          value={payment.method}
                          onValueChange={(value) =>
                            updatePaymentLine(payment.id, { method: value as PaymentMethod, cuentaId: '' })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {paymentMethodOptions.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>Referencia</Label>
                        <Input
                          value={payment.reference}
                          onChange={(event) => updatePaymentLine(payment.id, { reference: event.target.value })}
                          placeholder={index === 0 ? 'Comprobante, voucher, memo...' : 'Referencia opcional'}
                        />
                      </div>
                      <div className="sm:order-last sm:col-span-4">
                        <MoneyAccountField
                          label="Sale de"
                          datos={cuentasDinero}
                          uso="proveedores"
                          metodo={payment.method}
                          value={payment.cuentaId}
                          onChange={(cuentaId) => updatePaymentLine(payment.id, { cuentaId })}
                        />
                      </div>
                      <div className="flex items-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 text-destructive"
                          disabled={paymentForm.payments.length === 1}
                          onClick={() => removePaymentLine(payment.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {!previewAccountsOk && (
                <Alert className="border-amber-200 bg-amber-50 text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  <AlertTitle>Plan de cuentas incompleto</AlertTitle>
                  <AlertDescription>
                    Faltan cuentas activas para Cuentas por Pagar y la forma de pago seleccionada.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedPurchase(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void registerPayment()} disabled={saving || !previewAccountsOk}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Registrar pago
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MetricCard({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string | null;
  danger?: boolean;
}) {
  return (
    <Card className={danger ? 'border-red-100 bg-red-50/40' : 'border-blue-100 bg-blue-50/40'}>
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={danger ? 'text-3xl text-red-600' : 'text-3xl'}>
          {value === null ? <Skeleton className="h-9 w-28" /> : value}
        </CardTitle>
      </CardHeader>
    </Card>
  );
}
