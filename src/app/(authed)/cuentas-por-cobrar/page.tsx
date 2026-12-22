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
  ReceiptText,
  Search,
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
import { WithholdingDialog } from './_components/withholding-dialog';

type Invoice = {
  id: string;
  clienteId?: string;
  clienteNombre?: string;
  clienteIdentificacion?: string;
  fechaEmision?: string;
  fechaVencimiento?: string | null;
  esApertura?: boolean;
  numero?: string | null;
  estado?: string;
  estadoPago?: string;
  estadoSRI?: string;
  total?: number;
  subtotal?: number;
  ivaTotal?: number;
  cobrosTotal?: number;
  retencionesTotal?: number;
  saldoPendiente?: number;
};

type Account = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type CollectionForm = {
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

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;
const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const invoiceBalance = (invoice: Invoice) => {
  const explicitBalance = invoice.saldoPendiente;
  if (explicitBalance != null) return Math.max(roundMoney(explicitBalance), 0);
  return Math.max(fromCents(toCents(invoice.total) - toCents(invoice.cobrosTotal)), 0);
};

const projectedInvoiceBalance = (invoice: Invoice | null, amountValue: string) => {
  if (!invoice) return 0;
  return Math.max(fromCents(toCents(invoiceBalance(invoice)) - toCents(amountValue)), 0);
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

export default function CuentasPorCobrarPage() {
  const { userProfile, user } = useAuth();
  const companyId = userProfile?.activeCompanyId;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cuentasDinero, setCuentasDinero] = useState<CuentasDinero>(SIN_CUENTAS);
  const [cuentaCobro, setCuentaCobro] = useState('');
  const [search, setSearch] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [withholdingInvoice, setWithholdingInvoice] = useState<Invoice | null>(null);
  const [collectionForm, setCollectionForm] = useState<CollectionForm>({
    amount: '',
    date: format(new Date(), 'yyyy-MM-dd'),
    method: 'transferencia',
    reference: '',
  });

  const access = useMemo(
    () =>
      evaluateAccess('/cuentas-por-cobrar', {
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
        setInvoices([]);
        setAccounts([]);
        return;
      }

      const token = await user.getIdToken();
      const response = await fetch(`/api/accounts-receivable/list?companyId=${encodeURIComponent(companyId)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar cuentas por cobrar.');
      }

      setInvoices((result?.invoices ?? []) as Invoice[]);
      setAccounts((result?.accounts ?? []) as Account[]);
      setCuentasDinero(result?.cuentasDinero ?? SIN_CUENTAS);
    } finally {
      setLoading(false);
    }
  }, [companyId, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const receivableInvoices = useMemo(() => {
    const term = normalize(search.trim());

    return invoices
      .filter((invoice) => {
        const status = normalize(`${invoice.estado ?? ''} ${invoice.estadoPago ?? ''} ${invoice.estadoSRI ?? ''}`);
        const balance = invoiceBalance(invoice);

        if (status.includes('anulad')) return false;
        if (balance <= 0) return false;

        if (!term) return true;

        return (
          normalize(invoice.clienteNombre ?? '').includes(term) ||
          normalize(invoice.clienteIdentificacion ?? '').includes(term) ||
          normalize(invoice.numero ?? '').includes(term)
        );
      })
      .sort((a, b) => (b.fechaEmision ?? '').localeCompare(a.fechaEmision ?? ''));
  }, [invoices, search]);

  const totals = useMemo(
    () => ({
      documents: receivableInvoices.length,
      pending: receivableInvoices.reduce((sum, invoice) => sum + invoiceBalance(invoice), 0),
      collected: invoices.reduce((sum, invoice) => sum + numberValue(invoice.cobrosTotal) - numberValue(invoice.retencionesTotal), 0),
    }),
    [invoices, receivableInvoices]
  );

  const openCollectionDialog = (invoice: Invoice) => {
    const balance = invoiceBalance(invoice);
    setSelectedInvoice(invoice);
    setCollectionForm({
      amount: balance.toFixed(2),
      date: format(new Date(), 'yyyy-MM-dd'),
      method: 'transferencia',
      reference: '',
    });
  };

  const registerCollection = async () => {
    if (!companyId || !user || !selectedInvoice) return;

    if (!access.allowed) {
      alert(access.reason || 'No tienes acceso para registrar cobros.');
      return;
    }

    const amount = roundMoney(collectionForm.amount);
    const balance = invoiceBalance(selectedInvoice);

    if (toCents(amount) <= 0 || toCents(amount) > toCents(balance)) {
      alert('El cobro debe ser mayor a cero y no puede superar el saldo pendiente.');
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/accounts-receivable/collect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          facturaId: selectedInvoice.id,
          amount,
          date: collectionForm.date,
          method: collectionForm.method,
          reference: collectionForm.reference,
          cuentaId: cuentaCobro,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo registrar el cobro.');
      }

      setSelectedInvoice(null);
      await loadData();
    } catch (error: any) {
      alert(error.message || 'No se pudo registrar el cobro.');
    } finally {
      setSaving(false);
    }
  };

  const previewAccountsOk = useMemo(() => {
    const accountsReceivable = pickAccount(
      accounts,
      (account) => {
        const name = normalize(account.name);
        return name.includes('cuentas por cobrar') || name.includes('clientes');
      },
      'ASSET'
    );
    return Boolean(accountsReceivable && cuentaSugerida(cuentasDinero.opciones, cuentasDinero.usos, 'cobros', collectionForm.method));
  }, [accounts, cuentasDinero, collectionForm.method]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Cuentas por Cobrar
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona saldos pendientes y cobros a clientes.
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
                {access.reason || 'Tu rol o plan actual no permite operar cuentas por cobrar.'}
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <MetricCard label="Documentos pendientes" value={loading ? null : String(totals.documents)} />
            <MetricCard label="Saldo por cobrar" value={loading ? null : formatCurrency(totals.pending)} success />
            <MetricCard label="Cobrado registrado" value={loading ? null : formatCurrency(totals.collected)} />
          </div>

          <Card className="overflow-hidden border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <CardTitle>Obligaciones de clientes</CardTitle>
                  <CardDescription>
                    Facturas emitidas con saldo pendiente. Los cobros actualizan el estado de pago usado por IVA 104.
                  </CardDescription>
                </div>
                <div className="relative w-full max-w-md">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar cliente, identificacion o factura..."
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
              ) : receivableInvoices.length === 0 ? (
                <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                  No hay cuentas por cobrar pendientes.
                </div>
              ) : (
                <div className="overflow-hidden rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Factura</TableHead>
                        <TableHead>Fecha</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">Cobrado</TableHead>
                        <TableHead className="text-right">Saldo</TableHead>
                        <TableHead className="w-[290px] text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {receivableInvoices.map((invoice) => (
                        <TableRow key={invoice.id}>
                          <TableCell>
                            <p className="font-medium">{invoice.clienteNombre || 'Cliente sin nombre'}</p>
                            <p className="text-xs text-muted-foreground">{invoice.clienteIdentificacion || 'Sin identificacion'}</p>
                          </TableCell>
                          <TableCell>
                            {invoice.numero || 'Sin numero'}
                            {invoice.esApertura && <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">Apertura</span>}
                          </TableCell>
                          <TableCell>
                            {invoice.fechaEmision || 'Sin fecha'}
                            {invoice.fechaVencimiento && <p className="text-xs text-muted-foreground">Vence {invoice.fechaVencimiento}</p>}
                          </TableCell>
                          <TableCell className="text-right">{formatCurrency(invoice.total)}</TableCell>
                          <TableCell className="text-right">
                            {formatCurrency(numberValue(invoice.cobrosTotal) - numberValue(invoice.retencionesTotal))}
                            {numberValue(invoice.retencionesTotal) > 0 && (
                              <p className="text-xs text-muted-foreground" title="Para corregirla, reversa la retención desde la factura.">Retenido {formatCurrency(invoice.retencionesTotal)}</p>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-semibold text-green-700">
                            {formatCurrency(invoiceBalance(invoice))}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              {!invoice.esApertura && (
                                <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                  <Link href={`/facturacion/${invoice.id}`}>
                                    <ExternalLink className="mr-2 h-4 w-4" />
                                    Factura
                                  </Link>
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-[3px]"
                                disabled={!access.allowed || numberValue(invoice.retencionesTotal) > 0}
                                onClick={() => setWithholdingInvoice(invoice)}
                              >
                                <ReceiptText className="mr-2 h-4 w-4" />
                                {numberValue(invoice.retencionesTotal) > 0 ? 'Retenida' : 'Retención'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                                disabled={!access.allowed}
                                onClick={() => openCollectionDialog(invoice)}
                              >
                                <HandCoins className="mr-2 h-4 w-4" />
                                Cobrar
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

      {withholdingInvoice && companyId && (
        <WithholdingDialog
          companyId={companyId}
          invoice={withholdingInvoice}
          balance={invoiceBalance(withholdingInvoice)}
          accounts={accounts}
          onClose={() => setWithholdingInvoice(null)}
          onSaved={() => {
            setWithholdingInvoice(null);
            void loadData();
          }}
        />
      )}

      <Dialog open={Boolean(selectedInvoice)} onOpenChange={(open) => !open && setSelectedInvoice(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar cobro a cliente</DialogTitle>
            <DialogDescription>
              El cobro genera asiento automatico contra caja o bancos.
            </DialogDescription>
          </DialogHeader>

          {selectedInvoice && (
            <div className="space-y-4">
              <Alert
                className={
                  projectedInvoiceBalance(selectedInvoice, collectionForm.amount) <= 0.01
                    ? 'border-green-200 bg-green-50 text-green-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }
              >
                <AlertTriangle
                  className={`h-4 w-4 ${
                    projectedInvoiceBalance(selectedInvoice, collectionForm.amount) <= 0.01
                      ? 'text-green-700'
                      : 'text-red-700'
                  }`}
                />
                <AlertTitle>
                  {projectedInvoiceBalance(selectedInvoice, collectionForm.amount) <= 0.01
                    ? 'Saldo quedara cobrado'
                    : 'Saldo pendiente'}
                </AlertTitle>
                <AlertDescription>
                  {selectedInvoice.clienteNombre || 'Cliente'} debe pagar hasta {formatCurrency(invoiceBalance(selectedInvoice))}.
                  {' '}Saldo luego del cobro: {formatCurrency(projectedInvoiceBalance(selectedInvoice, collectionForm.amount))}.
                </AlertDescription>
              </Alert>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Monto a cobrar</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={collectionForm.amount}
                    onChange={(event) => setCollectionForm((current) => ({ ...current, amount: event.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Fecha de cobro</Label>
                  <div className="relative">
                    <CalendarDays className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="date"
                      value={collectionForm.date}
                      onChange={(event) => setCollectionForm((current) => ({ ...current, date: event.target.value }))}
                      className="pl-9"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Forma de cobro</Label>
                  <Select
                    value={collectionForm.method}
                    onValueChange={(value) => {
                      setCuentaCobro('');
                      setCollectionForm((current) => ({
                        ...current,
                        method: value as CollectionForm['method'],
                      }));
                    }}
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
                <MoneyAccountField
                  label="Entra a"
                  datos={cuentasDinero}
                  uso="cobros"
                  metodo={collectionForm.method}
                  value={cuentaCobro}
                  onChange={setCuentaCobro}
                />
                <div className="space-y-2">
                  <Label>Referencia</Label>
                  <Input
                    value={collectionForm.reference}
                    onChange={(event) => setCollectionForm((current) => ({ ...current, reference: event.target.value }))}
                    placeholder="Comprobante, transferencia, memo..."
                  />
                </div>
              </div>

              {!previewAccountsOk && (
                <Alert className="border-amber-200 bg-amber-50 text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  <AlertTitle>Plan de cuentas incompleto</AlertTitle>
                  <AlertDescription>
                    Faltan cuentas activas para Cuentas por Cobrar y la forma de cobro seleccionada.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedInvoice(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void registerCollection()} disabled={saving || !previewAccountsOk}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Registrar cobro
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
  success = false,
}: {
  label: string;
  value: string | null;
  success?: boolean;
}) {
  return (
    <Card className={success ? 'border-green-100 bg-green-50/40' : 'border-blue-100 bg-blue-50/40'}>
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={success ? 'text-3xl text-green-700' : 'text-3xl'}>
          {value === null ? <Skeleton className="h-9 w-28" /> : value}
        </CardTitle>
      </CardHeader>
    </Card>
  );
}
