'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import {
  AlertTriangle,
  CalendarDays,
  ExternalLink,
  HandCoins,
  Loader2,
  Lock,
  Search,
} from 'lucide-react';
import { format } from 'date-fns';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
import { db } from '@/lib/firebase';
import { evaluateAccess } from '@/lib/access-control';

type Purchase = {
  id: string;
  proveedorId?: string;
  proveedorNombre?: string;
  proveedorRuc?: string;
  fecha?: string;
  numeroDocumento?: string | null;
  formaPago?: string | null;
  estado?: string;
  total?: number;
  pagosTotal?: number;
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
  amount: string;
  date: string;
  method: 'efectivo' | 'transferencia';
  reference: string;
};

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

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const purchaseBalance = (purchase: Purchase) => {
  const explicitBalance = purchase.saldoPendiente;
  if (explicitBalance != null) return Math.max(numberValue(explicitBalance), 0);
  return Math.max(numberValue(purchase.total) - numberValue(purchase.pagosTotal), 0);
};

const projectedPurchaseBalance = (purchase: Purchase | null, amountValue: string) => {
  if (!purchase) return 0;
  return Math.max(purchaseBalance(purchase) - numberValue(amountValue), 0);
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
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState('');
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null);
  const [paymentForm, setPaymentForm] = useState<PaymentForm>({
    amount: '',
    date: format(new Date(), 'yyyy-MM-dd'),
    method: 'transferencia',
    reference: '',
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
      const [purchasesSnap, accountsSnap] = await Promise.all([
        getDocs(query(collection(db, 'companies', companyId, 'compras'), orderBy('createdAt', 'desc'))),
        getDocs(query(collection(db, 'companies', companyId, 'chart_of_accounts'), orderBy('code'))),
      ]);

      setPurchases(
        purchasesSnap.docs.map((item) => ({
          id: item.id,
          ...(item.data() as Omit<Purchase, 'id'>),
        }))
      );
      setAccounts(
        accountsSnap.docs.map((item) => ({
          id: item.id,
          code: item.data().code ?? item.id,
          name: item.data().name ?? '',
          type: item.data().type ?? '',
          isActive: item.data().isActive !== false,
          acceptsEntries: item.data().acceptsEntries,
        }))
      );
    } finally {
      setLoading(false);
    }
  }, [companyId]);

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
        if (!method.includes('credito') && balance <= 0) return false;
        if (balance <= 0) return false;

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
      amount: balance.toFixed(2),
      date: format(new Date(), 'yyyy-MM-dd'),
      method: 'transferencia',
      reference: '',
    });
  };

  const registerPayment = async () => {
    if (!companyId || !user || !selectedPurchase) return;

    if (!access.allowed) {
      alert(access.reason || 'No tienes acceso para registrar pagos.');
      return;
    }

    const amount = numberValue(paymentForm.amount);
    const balance = purchaseBalance(selectedPurchase);

    if (amount <= 0 || amount > balance) {
      alert('El pago debe ser mayor a cero y no puede superar el saldo pendiente.');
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
          method: paymentForm.method,
          reference: paymentForm.reference,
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
    const cashAccount = pickAccount(
      accounts,
      (account) => {
        const name = normalize(account.name);
        return name.includes('caja') || name.includes('efectivo');
      },
      'ASSET'
    );
    const bankAccount = pickAccount(
      accounts,
      (account) => normalize(account.name).includes('banco'),
      'ASSET'
    );
    return Boolean(accountsPayable && (paymentForm.method === 'efectivo' ? cashAccount : bankAccount));
  }, [accounts, paymentForm.method]);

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
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          {!access.allowed && (
            <Alert className="border-amber-200 bg-amber-50 text-amber-900">
              <Lock className="h-4 w-4 text-amber-700" />
              <AlertTitle>Modulo bloqueado</AlertTitle>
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
                    Solo se muestran compras a credito con saldo pendiente.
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
                          <TableCell>{purchase.numeroDocumento || 'Sin numero'}</TableCell>
                          <TableCell>{purchase.fecha || 'Sin fecha'}</TableCell>
                          <TableCell className="text-right">{formatCurrency(purchase.total)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(purchase.pagosTotal)}</TableCell>
                          <TableCell className="text-right font-semibold text-red-600">
                            {formatCurrency(purchaseBalance(purchase))}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                <Link href={`/compras/${purchase.id}`}>
                                  <ExternalLink className="mr-2 h-4 w-4" />
                                  Ficha
                                </Link>
                              </Button>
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
              El pago genera asiento automatico contra caja o bancos.
            </DialogDescription>
          </DialogHeader>

          {selectedPurchase && (
            <div className="space-y-4">
              <Alert
                className={
                  projectedPurchaseBalance(selectedPurchase, paymentForm.amount) <= 0.01
                    ? 'border-green-200 bg-green-50 text-green-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }
              >
                <AlertTriangle
                  className={`h-4 w-4 ${
                    projectedPurchaseBalance(selectedPurchase, paymentForm.amount) <= 0.01
                      ? 'text-green-700'
                      : 'text-red-700'
                  }`}
                />
                <AlertTitle>
                  {projectedPurchaseBalance(selectedPurchase, paymentForm.amount) <= 0.01
                    ? 'Saldo quedara pagado'
                    : 'Saldo pendiente'}
                </AlertTitle>
                <AlertDescription>
                  {selectedPurchase.proveedorNombre || 'Proveedor'} debe recibir hasta {formatCurrency(purchaseBalance(selectedPurchase))}.
                  {' '}Saldo luego del pago: {formatCurrency(projectedPurchaseBalance(selectedPurchase, paymentForm.amount))}.
                </AlertDescription>
              </Alert>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Monto a pagar</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={paymentForm.amount}
                    onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))}
                  />
                </div>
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
                <div className="space-y-2">
                  <Label>Forma de pago</Label>
                  <Select
                    value={paymentForm.method}
                    onValueChange={(value) =>
                      setPaymentForm((current) => ({
                        ...current,
                        method: value as PaymentForm['method'],
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="transferencia">Transferencia / banco</SelectItem>
                      <SelectItem value="efectivo">Efectivo / caja</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Referencia</Label>
                  <Input
                    value={paymentForm.reference}
                    onChange={(event) => setPaymentForm((current) => ({ ...current, reference: event.target.value }))}
                    placeholder="Comprobante, transferencia, memo..."
                  />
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
