'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileSpreadsheet, Loader2, ShieldCheck, ShieldX, Wallet } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';

type ManualRequest = Record<string, any> & { id: string };
type StripeTransaction = Record<string, any> & { id: string };
type BankMovement = Record<string, any> & { id: string };
type BillingAuditEntry = Record<string, any> & { id: string };

function normalizeText(value: unknown) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export default function AdminBillingPage() {
  const { user, isLoading } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const [tab, setTab] = useState('manual');
  const [loading, setLoading] = useState(true);
  const [manualRequests, setManualRequests] = useState<ManualRequest[]>([]);
  const [stripeTransactions, setStripeTransactions] = useState<StripeTransaction[]>([]);
  const [bankMovements, setBankMovements] = useState<BankMovement[]>([]);
  const [billingAuditLog, setBillingAuditLog] = useState<BillingAuditEntry[]>([]);
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [rejectionReason, setRejectionReason] = useState<Record<string, string>>({});
  const [bankFile, setBankFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;

    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/admin/billing', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar el panel.');

      setManualRequests(result.manualRequests || []);
      setStripeTransactions(result.stripeTransactions || []);
      setBankMovements(result.bankMovements || []);
      setBillingAuditLog(result.billingAuditLog || []);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Acceso administrativo',
        description: error.message || 'No se pudo cargar el panel.',
      });
    } finally {
      setLoading(false);
    }
  }, [toast, user]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }

    if (user) {
      void load();
    }
  }, [isLoading, load, router, user]);

  const suggestions = useMemo(() => {
    return manualRequests.reduce<Record<string, BankMovement | null>>((acc, request) => {
      const paymentDate = new Date(request.paymentDate || request.createdAt || Date.now());
      const paymentAmount = Number(request.amount || 0);
      const reference = normalizeText(request.referenceNumber);

      const match =
        bankMovements.find((movement) => {
          const bankDate = new Date(movement.transactionDate || movement.createdAt || Date.now());
          const sameAmount = Math.abs(Number(movement.amount || 0) - paymentAmount) < 0.01;
          const nearDate =
            Math.abs(bankDate.getTime() - paymentDate.getTime()) <= 1000 * 60 * 60 * 24 * 3;
          const sameReference =
            reference.length > 0 &&
            normalizeText(movement.referenceNumber || movement.description).includes(reference);

          return sameAmount && (nearDate || sameReference);
        }) || null;

      acc[request.id] = match;
      return acc;
    }, {});
  }, [bankMovements, manualRequests]);

  const auditByRequest = useMemo(() => {
    return billingAuditLog.reduce<Record<string, BillingAuditEntry[]>>((acc, entry) => {
      const requestId = String(entry.requestId || '');
      if (!requestId) return acc;
      if (!acc[requestId]) acc[requestId] = [];
      acc[requestId].push(entry);
      return acc;
    }, {});
  }, [billingAuditLog]);

  const handleAction = async (requestId: string, action: 'APPROVE' | 'OBSERVE' | 'REJECT') => {
    if (!user) return;

    setIsSubmitting(requestId + action);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/admin/billing', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestId,
          action,
          adminNotes: adminNotes[requestId] || '',
          rejectionReason: rejectionReason[requestId] || '',
          matchedBankMovementId: suggestions[requestId]?.id || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo actualizar la solicitud.');

      toast({
        title: 'Solicitud actualizada',
        description: `La solicitud ${requestId} cambió a ${action}.`,
      });
      await load();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo actualizar la solicitud',
        description: error.message || 'Intenta nuevamente.',
      });
    } finally {
      setIsSubmitting(null);
    }
  };

  const openProof = async (companyId: string, pathname: string) => {
    if (!user || !pathname) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/blob/file?companyId=${encodeURIComponent(companyId)}&pathname=${encodeURIComponent(pathname)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || 'No se pudo abrir el comprobante.');
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      window.open(objectUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo abrir el comprobante',
        description: error.message || 'Intenta nuevamente.',
      });
    }
  };

  const uploadBankFile = async () => {
    if (!user || !bankFile) return;

    setIsSubmitting('upload-bank');
    try {
      const raw = await bankFile.text();
      const rows = raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      if (rows.length < 2) {
        throw new Error('El archivo debe incluir encabezado y al menos una fila.');
      }

      const headers = rows[0].split(',').map((value) => value.trim().toLowerCase());
      const movements = rows.slice(1).map((row) => {
        const values = row.split(',').map((value) => value.trim());
        const record = Object.fromEntries(headers.map((header, index) => [header, values[index] || '']));
        return {
          bankName: record.bank || record.banco,
          accountNumber: record.account || record.cuenta,
          transactionDate: record.date || record.fecha,
          referenceNumber: record.reference || record.referencia,
          description: record.description || record.detalle,
          amount: Number(record.amount || record.monto || 0),
          currency: record.currency || record.moneda || 'USD',
        };
      });

      const token = await user.getIdToken();
      const response = await fetch('/api/admin/billing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ movements }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar el estado de cuenta.');

      toast({
        title: 'Estado de cuenta cargado',
        description: 'Los movimientos quedaron disponibles para conciliación manual.',
      });
      setBankFile(null);
      await load();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Carga bancaria fallida',
        description: error.message || 'Revisa el archivo CSV.',
      });
    } finally {
      setIsSubmitting(null);
    }
  };

  return (
    <div className="min-h-screen bg-background p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Panel administrativo de billing</h1>
          <p className="text-muted-foreground">
            Revisa Stripe, pagos manuales y movimientos bancarios fuera del flujo normal de la app.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="flex items-center justify-between p-6">
              <div>
                <p className="text-sm text-muted-foreground">Solicitudes manuales</p>
                <p className="text-2xl font-bold">{manualRequests.length}</p>
              </div>
              <Wallet className="h-8 w-8 text-primary" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center justify-between p-6">
              <div>
                <p className="text-sm text-muted-foreground">Eventos Stripe</p>
                <p className="text-2xl font-bold">{stripeTransactions.length}</p>
              </div>
              <ShieldCheck className="h-8 w-8 text-emerald-500" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center justify-between p-6">
              <div>
                <p className="text-sm text-muted-foreground">Movimientos banco</p>
                <p className="text-2xl font-bold">{bankMovements.length}</p>
              </div>
              <FileSpreadsheet className="h-8 w-8 text-amber-500" />
            </CardContent>
          </Card>
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="manual">Pagos manuales</TabsTrigger>
            <TabsTrigger value="stripe">Stripe</TabsTrigger>
            <TabsTrigger value="bank">Estado de cuenta</TabsTrigger>
          </TabsList>

          <TabsContent value="manual">
            <Card>
              <CardHeader>
                <CardTitle>Solicitudes de depósito y transferencia</CardTitle>
                <CardDescription>
                  Aprueba, observa o rechaza según el comprobante y la comparación con banco.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <div className="py-10 text-center text-muted-foreground">
                    <Loader2 className="mx-auto mb-3 h-5 w-5 animate-spin" />
                    Cargando solicitudes...
                  </div>
                ) : (
                  <div className="space-y-6">
                    {manualRequests.map((request) => (
                      <div key={request.id} className="rounded-lg border p-4">
                        <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
                          <div className="space-y-2 text-sm">
                            <p><span className="font-semibold">Empresa:</span> {request.companyName}</p>
                            <p><span className="font-semibold">Solicitante:</span> {request.userEmail}</p>
                            <p><span className="font-semibold">Plan:</span> {request.currentPlan} → {request.requestedPlan}</p>
                            <p><span className="font-semibold">Pago:</span> {request.paymentMethod} · ${Number(request.amount || 0).toFixed(2)}</p>
                            <p><span className="font-semibold">Banco:</span> {request.bankName} · {request.destinationAccount}</p>
                            <p><span className="font-semibold">Referencia:</span> {request.referenceNumber}</p>
                            <p><span className="font-semibold">Estado:</span> {request.status}</p>
                            {request.proofStoragePath ? (
                              <button
                                type="button"
                                className="text-left text-primary underline"
                                onClick={() => void openProof(String(request.companyId || ''), String(request.proofStoragePath))}
                              >
                                Ver comprobante
                              </button>
                            ) : request.proofUrl ? (
                              <a className="text-primary underline" href={request.proofUrl} target="_blank" rel="noreferrer">
                                Ver comprobante
                              </a>
                            ) : null}

                            {auditByRequest[request.id]?.length ? (
                              <div className="mt-4 rounded-lg bg-muted/50 p-3">
                                <p className="mb-2 font-semibold">Historial interno</p>
                                <div className="space-y-2">
                                  {auditByRequest[request.id].slice(0, 4).map((entry) => (
                                    <div key={entry.id} className="text-xs text-muted-foreground">
                                      <span className="font-medium text-foreground">{entry.action}</span>
                                      {' · '}
                                      {entry.actorEmail || 'sistema'}
                                      {entry.adminNotes ? ` · ${entry.adminNotes}` : ''}
                                      {entry.rejectionReason ? ` · ${entry.rejectionReason}` : ''}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                          </div>

                          <div className="space-y-3">
                            <div className="rounded-lg bg-muted p-3 text-sm">
                              <p className="font-semibold">Sugerencia de conciliación</p>
                              {suggestions[request.id] ? (
                                <p className="text-muted-foreground">
                                  {suggestions[request.id]?.bankName} · {suggestions[request.id]?.transactionDate} · $
                                  {Number(suggestions[request.id]?.amount || 0).toFixed(2)}
                                </p>
                              ) : (
                                <p className="text-muted-foreground">No se encontró una coincidencia automática clara.</p>
                              )}
                            </div>

                            <Textarea
                              value={adminNotes[request.id] || ''}
                              onChange={(event) =>
                                setAdminNotes((current) => ({ ...current, [request.id]: event.target.value }))
                              }
                              placeholder="Notas administrativas"
                            />

                            <Textarea
                              value={rejectionReason[request.id] || ''}
                              onChange={(event) =>
                                setRejectionReason((current) => ({ ...current, [request.id]: event.target.value }))
                              }
                              placeholder="Motivo de rechazo u observación"
                            />

                            <div className="flex flex-wrap gap-2">
                              <Button
                                onClick={() => void handleAction(request.id, 'APPROVE')}
                                disabled={isSubmitting !== null}
                              >
                                {isSubmitting === request.id + 'APPROVE' ? (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                  <ShieldCheck className="mr-2 h-4 w-4" />
                                )}
                                Aprobar
                              </Button>
                              <Button
                                variant="outline"
                                onClick={() => void handleAction(request.id, 'OBSERVE')}
                                disabled={isSubmitting !== null}
                              >
                                Observar
                              </Button>
                              <Button
                                variant="destructive"
                                onClick={() => void handleAction(request.id, 'REJECT')}
                                disabled={isSubmitting !== null}
                              >
                                <ShieldX className="mr-2 h-4 w-4" />
                                Rechazar
                              </Button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}

                    {manualRequests.length === 0 ? (
                      <div className="py-10 text-center text-muted-foreground">
                        No hay solicitudes manuales registradas.
                      </div>
                    ) : null}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="stripe">
            <Card>
              <CardHeader>
                <CardTitle>Transacciones Stripe</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Evento</TableHead>
                      <TableHead>Usuario</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead>Monto</TableHead>
                      <TableHead>Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stripeTransactions.map((transaction) => (
                      <TableRow key={transaction.id}>
                        <TableCell>{transaction.eventType}</TableCell>
                        <TableCell>{transaction.userId}</TableCell>
                        <TableCell>{transaction.plan || '-'}</TableCell>
                        <TableCell>${Number(transaction.amount || 0).toFixed(2)}</TableCell>
                        <TableCell>{transaction.status}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="bank">
            <Card>
              <CardHeader>
                <CardTitle>Estado de cuenta bancario</CardTitle>
                <CardDescription>
                  Carga un CSV con columnas: bank, account, date, reference, description, amount, currency.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[280px] space-y-2">
                    <Input
                      type="file"
                      accept=".csv"
                      onChange={(event) => setBankFile(event.target.files?.[0] || null)}
                    />
                  </div>
                  <Button onClick={() => void uploadBankFile()} disabled={!bankFile || isSubmitting !== null}>
                    {isSubmitting === 'upload-bank' ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="mr-2 h-4 w-4" />
                    )}
                    Cargar movimientos
                  </Button>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Banco</TableHead>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Referencia</TableHead>
                      <TableHead>Detalle</TableHead>
                      <TableHead>Monto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bankMovements.map((movement) => (
                      <TableRow key={movement.id}>
                        <TableCell>{movement.bankName}</TableCell>
                        <TableCell>{movement.transactionDate}</TableCell>
                        <TableCell>{movement.referenceNumber || '-'}</TableCell>
                        <TableCell>{movement.description || '-'}</TableCell>
                        <TableCell>${Number(movement.amount || 0).toFixed(2)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
