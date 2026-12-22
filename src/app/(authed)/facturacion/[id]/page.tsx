'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ExternalLink, FileCode2, FileDown, FileSearch, Loader2, Mail, ReceiptText, RotateCcw, Send } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';

type InvoiceItem = {
  productoId?: string | null;
  codigo?: string;
  descripcion?: string;
  cantidad?: number;
  precioUnitario?: number;
  descuento?: number;
  tarifaIva?: number;
  total?: number;
};

type Invoice = {
  id: string;
  numero?: string;
  clienteId?: string;
  clienteNombre?: string;
  clienteIdentificacion?: string;
  clienteEmail?: string;
  clienteDireccion?: string;
  fechaEmision?: string;
  formaPago?: string;
  observaciones?: string;
  subtotal?: number;
  descuentoTotal?: number;
  ivaTotal?: number;
  total?: number;
  estado?: string;
  estadoPago?: string;
  estadoSRI?: string;
  correo?: { estado?: 'enviado' | 'error' | 'omitido'; destinatario?: string; detalle?: string | null; at?: string };
  cobrosTotal?: number;
  retencionesTotal?: number;
  saldoPendiente?: number;
  items?: InvoiceItem[];
};

type Payment = {
  id: string;
  amount?: number;
  date?: string;
  method?: string;
  reference?: string | null;
  journalEntryId?: string | null;
  reversalJournalEntryId?: string | null;
  status?: string | null;
};

type JournalEntry = {
  id: string;
  date?: string;
  description?: string;
  reference?: {
    module?: string;
    operationId?: string;
  };
  totals?: {
    debe?: number;
    haber?: number;
  };
  status?: string;
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;
const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundMoney(value));

const invoiceBalance = (invoice: Invoice) => {
  if (invoice.saldoPendiente != null) return Math.max(roundMoney(invoice.saldoPendiente), 0);
  return Math.max(fromCents(toCents(invoice.total) - toCents(invoice.cobrosTotal)), 0);
};

const itemSubtotal = (item: InvoiceItem) => {
  const quantity = numberValue(item.cantidad);
  const unitPrice = numberValue(item.precioUnitario);
  const discount = numberValue(item.descuento);
  return Math.max(quantity * unitPrice * (1 - discount / 100), 0);
};

const itemIva = (item: InvoiceItem) => itemSubtotal(item) * (numberValue(item.tarifaIva) / 100);

const getTaxImpact = (invoice: Invoice) => {
  const items = invoice.items ?? [];
  const base15 = items
    .filter((item) => numberValue(item.tarifaIva) > 0)
    .reduce((sum, item) => sum + itemSubtotal(item), 0);
  const base0 = items
    .filter((item) => numberValue(item.tarifaIva) <= 0)
    .reduce((sum, item) => sum + itemSubtotal(item), 0);
  const iva = items.reduce((sum, item) => sum + itemIva(item), 0);
  return { base15, base0, iva };
};

export default function FacturaDetallePage() {
  const params = useParams<{ id: string }>();
  const invoiceId = typeof params?.id === 'string' ? params.id : '';
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [linkedEntries, setLinkedEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [descargando, setDescargando] = useState<'ride' | 'xml' | null>(null);
  const [correoAbierto, setCorreoAbierto] = useState(false);
  const [correoDestino, setCorreoDestino] = useState('');
  const [enviandoCorreo, setEnviandoCorreo] = useState(false);
  const [emitiendo, setEmitiendo] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reversingPaymentId, setReversingPaymentId] = useState<string | null>(null);

  const loadInvoice = useCallback(async () => {
    if (!companyId || !invoiceId || !user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/facturacion/${invoiceId}/detail?companyId=${encodeURIComponent(companyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar la factura.');
      }

      setLoadError(null);
      setInvoice(result.invoice ?? null);
      setPayments(result.payments ?? []);
      setLinkedEntries(result.linkedEntries ?? []);
    } catch (error: any) {
      const message = error.message || 'Revisa permisos, plan o empresa activa.';
      setLoadError(message);
      setInvoice(null);
      setPayments([]);
      setLinkedEntries([]);
      toast({
        variant: 'destructive',
        title: 'No se pudo cargar la factura',
        description: message,
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, invoiceId, toast, user]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  const taxImpact = useMemo(() => (invoice ? getTaxImpact(invoice) : null), [invoice]);

  const reverseCollection = async (payment: Payment) => {
    if (!companyId || !user || !payment.id) return;

    const confirmed = confirm(
      `¿Deseas reversar ${payment.method === 'retencion' ? 'esta retención' : 'este cobro'} por ${formatCurrency(payment.amount)}? Se generará un asiento inverso y el saldo de la factura quedara pendiente nuevamente.`
    );
    if (!confirmed) return;

    setReversingPaymentId(payment.id);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/accounts-receivable/payments/${payment.id}/reverse`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'No se pudo reversar el cobro.');
      }

      toast({
        title: 'Cobro reversado',
        description: `Se genero el asiento inverso ${result.reversalEntryId}.`,
      });
      await loadInvoice();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo reversar el cobro',
        description: error.message || 'Revisa permisos, plan o asiento original.',
      });
    } finally {
      setReversingPaymentId(null);
    }
  };

  const autorizada = String(invoice?.estadoSRI || '').toUpperCase() === 'AUTORIZADO';

  // RIDE (PDF) y XML autorizado: se piden con el token y se descargan como archivo.
  const descargar = async (tipo: 'ride' | 'xml') => {
    if (!companyId || !user || !invoiceId) return;
    setDescargando(tipo);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/facturacion/${invoiceId}/${tipo}?companyId=${encodeURIComponent(companyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'No se pudo descargar el archivo.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = tipo === 'ride'
        ? `RIDE-factura-${invoice?.numero || invoiceId}.pdf`
        : `factura-${invoice?.numero || invoiceId}.xml`;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error al descargar', description: error.message });
    } finally {
      setDescargando(null);
    }
  };

  const emitir = async () => {
    if (!companyId || !user || !invoiceId) return;
    setEmitiendo(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/facturacion/${invoiceId}/emitir`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const detalle = Array.isArray(result?.mensajes) && result.mensajes.length ? `\n${result.mensajes.join('\n')}` : '';
        throw new Error(`${result?.error || 'No se pudo emitir la factura.'}${detalle}`);
      }
      toast({
        title: 'Factura emitida',
        description:
          `Estado SRI: ${result.estadoSRI}.` +
          (result.correo?.status === 'sent' ? ' RIDE y XML enviados al cliente por correo.' : ''),
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al emitir',
        description: <span className="whitespace-pre-line">{error.message}</span>,
        duration: 20000,
      });
    } finally {
      setEmitiendo(false);
      await loadInvoice();
    }
  };

  const enviarCorreo = async () => {
    if (!companyId || !user || !invoiceId) return;
    setEnviandoCorreo(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/facturacion/${invoiceId}/enviar-correo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, to: correoDestino.trim() }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || 'No se pudo enviar el correo.');
      toast({ title: 'Factura enviada', description: `RIDE y XML enviados a ${correoDestino.trim()}.` });
      setCorreoAbierto(false);
      setInvoice((actual) =>
        actual
          ? { ...actual, correo: { estado: 'enviado', destinatario: correoDestino.trim(), at: new Date().toISOString() } }
          : actual
      );
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'No se envió', description: error.message });
    } finally {
      setEnviandoCorreo(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Detalle de factura
            </h1>
            <p className="text-sm text-muted-foreground">
              Cliente, detalle, cobros, asiento e impacto IVA mensual.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {invoice && !autorizada && (
            <Button className="rounded-[3px]" disabled={emitiendo} onClick={() => void emitir()}>
              {emitiendo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              {String(invoice.estadoSRI || '').toUpperCase() === 'NO ENVIADO' || !invoice.estadoSRI
                ? 'Emitir al SRI'
                : 'Reintentar envío al SRI'}
            </Button>
          )}
          {autorizada && (
            <>
              <Button
                variant="outline"
                className="rounded-[3px]"
                disabled={descargando !== null}
                onClick={() => descargar('ride')}
              >
                {descargando === 'ride' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
                RIDE (PDF)
              </Button>
              <Button
                variant="outline"
                className="rounded-[3px]"
                disabled={descargando !== null}
                onClick={() => descargar('xml')}
              >
                {descargando === 'xml' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileCode2 className="mr-2 h-4 w-4" />}
                XML autorizado
              </Button>
              <Button
                variant="outline"
                className="rounded-[3px]"
                disabled={enviandoCorreo}
                title={
                  invoice?.correo?.estado === 'enviado'
                    ? `Enviada a ${invoice.correo.destinatario}`
                    : invoice?.correo?.detalle || undefined
                }
                onClick={() => {
                  setCorreoDestino(invoice?.correo?.destinatario || invoice?.clienteEmail || '');
                  setCorreoAbierto(true);
                }}
              >
                <Mail className="mr-2 h-4 w-4" />
                {invoice?.correo?.estado === 'enviado' ? 'Reenviar por correo' : 'Enviar por correo'}
              </Button>
            </>
          )}
          <Button asChild variant="outline" className="rounded-[3px]">
            <Link href="/facturacion">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a facturacion
            </Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl">
          {loading ? (
            <Card>
              <CardContent className="space-y-4 p-6">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-5 w-96" />
                <Skeleton className="h-96 w-full" />
              </CardContent>
            </Card>
          ) : !invoice || !taxImpact ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 p-10 text-center">
                <FileSearch className="h-10 w-10 text-muted-foreground" />
                <p className="text-lg font-semibold">
                  {loadError ? 'No se pudo abrir la factura' : 'Factura no encontrada'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {loadError || 'El documento solicitado no existe o no pertenece a la empresa activa.'}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <ReceiptText className="h-5 w-5" />
                      Documento
                    </CardTitle>
                    <CardDescription>Datos principales de la factura.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <InfoRow label="Numero" value={invoice.numero || invoice.id} />
                    <InfoRow label="Cliente" value={invoice.clienteNombre || 'Sin cliente'} />
                    <InfoRow label="Identificacion" value={invoice.clienteIdentificacion || 'No registrada'} />
                    <InfoRow label="Fecha" value={invoice.fechaEmision || 'Sin fecha'} />
                    <InfoRow label="Forma de pago" value={invoice.formaPago || 'No registrada'} />
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Estado</span>
                      <Badge variant="outline">{invoice.estado || 'Sin estado'}</Badge>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Pago</span>
                      <Badge variant={invoice.estadoPago === 'Pagada' ? 'default' : 'outline'}>
                        {invoice.estadoPago || 'Pendiente'}
                      </Badge>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">SRI</span>
                      <Badge variant={autorizada ? 'default' : 'outline'}>
                        {invoice.estadoSRI || 'No enviado'}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Detalle de venta</CardTitle>
                    <CardDescription>Productos, cantidades, descuentos e IVA.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-hidden rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Descripcion</TableHead>
                            <TableHead className="text-right">Cantidad</TableHead>
                            <TableHead className="text-right">Precio</TableHead>
                            <TableHead className="text-right">Desc.</TableHead>
                            <TableHead className="text-right">IVA</TableHead>
                            <TableHead className="text-right">Total</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(invoice.items ?? []).map((item, index) => (
                            <TableRow key={`${item.productoId ?? item.codigo ?? index}`}>
                              <TableCell>
                                <p className="font-medium">{item.descripcion || 'Linea sin descripcion'}</p>
                                <p className="text-xs text-muted-foreground">{item.codigo || item.productoId || 'Sin codigo'}</p>
                              </TableCell>
                              <TableCell className="text-right">{numberValue(item.cantidad).toLocaleString('es-EC')}</TableCell>
                              <TableCell className="text-right">{formatCurrency(item.precioUnitario)}</TableCell>
                              <TableCell className="text-right">{numberValue(item.descuento).toLocaleString('es-EC')}%</TableCell>
                              <TableCell className="text-right">{numberValue(item.tarifaIva).toLocaleString('es-EC')}%</TableCell>
                              <TableCell className="text-right">{formatCurrency(item.total ?? itemSubtotal(item) + itemIva(item))}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 md:grid-cols-4">
                <MetricCard label="Subtotal" value={formatCurrency(invoice.subtotal)} />
                <MetricCard label="IVA" value={formatCurrency(invoice.ivaTotal)} />
                <MetricCard
                  label={numberValue(invoice.retencionesTotal) > 0 ? `Cobrado (y ${formatCurrency(invoice.retencionesTotal)} retenido)` : 'Cobrado'}
                  value={formatCurrency(numberValue(invoice.cobrosTotal) - numberValue(invoice.retencionesTotal))}
                />
                <MetricCard label="Saldo" value={formatCurrency(invoiceBalance(invoice))} highlight />
              </div>

              <div className="grid gap-6 xl:grid-cols-3">
                <Card>
                  <CardHeader>
                    <CardTitle>Historial de cobros</CardTitle>
                    <CardDescription>Cobros y retenciones aplicados a esta factura.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {payments.length === 0 ? (
                      <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                        Aun no hay cobros aplicados.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {payments.map((payment) => (
                          <div key={payment.id} className="rounded-md border p-3 text-sm">
                            <div className="flex justify-between gap-3">
                              <div className="flex items-center gap-2">
                                <span className="font-medium">{formatCurrency(payment.amount)}</span>
                                {payment.status === 'reversed' && (
                                  <Badge variant="outline" className="border-amber-200 text-amber-700">
                                    Reversado
                                  </Badge>
                                )}
                              </div>
                              <span>{payment.date || 'Sin fecha'}</span>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {payment.method === 'retencion' ? 'Retención recibida' : payment.method || 'Método no registrado'} | {payment.reference || 'Sin referencia'}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {payment.journalEntryId && (
                                <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                  <Link href={`/libro-diario/${payment.journalEntryId}`}>
                                    <ExternalLink className="mr-2 h-4 w-4" />
                                    Abrir asiento
                                  </Link>
                                </Button>
                              )}
                              {payment.reversalJournalEntryId && (
                                <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                  <Link href={`/libro-diario/${payment.reversalJournalEntryId}`}>
                                    <ExternalLink className="mr-2 h-4 w-4" />
                                    Abrir reverso
                                  </Link>
                                </Button>
                              )}
                              {payment.status !== 'reversed' && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="rounded-[3px] text-destructive hover:text-destructive"
                                  disabled={reversingPaymentId === payment.id}
                                  onClick={() => void reverseCollection(payment)}
                                >
                                  {reversingPaymentId === payment.id ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                  ) : (
                                    <RotateCcw className="mr-2 h-4 w-4" />
                                  )}
                                  {payment.method === 'retencion' ? 'Reversar retención' : 'Reversar cobro'}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Asientos vinculados</CardTitle>
                    <CardDescription>Facturacion y cobros relacionados.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {linkedEntries.length === 0 ? (
                      <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                        No hay asiento vinculado.
                      </div>
                    ) : (
                      linkedEntries.map((entry) => (
                        <div key={entry.id} className="rounded-md border p-3 text-sm">
                          <p className="font-medium">{entry.description || entry.id}</p>
                          <p className="text-xs text-muted-foreground">
                            {entry.date || 'Sin fecha'} | {formatCurrency(entry.totals?.debe)}
                          </p>
                          <Button asChild variant="outline" size="sm" className="mt-2 rounded-[3px]">
                            <Link href={`/libro-diario/${entry.id}`}>
                              <ExternalLink className="mr-2 h-4 w-4" />
                              Abrir asiento
                            </Link>
                          </Button>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Impacto IVA 104</CardTitle>
                    <CardDescription>Casilleros alimentados por esta factura.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <TaxRow label="Casillero 401 - ventas gravadas" value={taxImpact.base15} />
                    <TaxRow label="Casillero 403/405 - ventas 0%" value={taxImpact.base0} />
                    <TaxRow label="Casillero 429 - IVA ventas" value={taxImpact.iva} />
                    <div className="rounded-md bg-blue-50 p-3 text-blue-900">
                      Estado de pago para 104: <strong>{invoice.estadoPago || 'Pendiente'}</strong>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </div>
      </main>
      <AlertDialog open={correoAbierto} onOpenChange={setCorreoAbierto}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar factura por correo</AlertDialogTitle>
            <AlertDialogDescription>
              Se envían el RIDE (PDF) y el XML autorizado.
              {invoice?.correo?.estado === 'enviado' && invoice.correo.destinatario
                ? ` Ya se envió a ${invoice.correo.destinatario}.`
                : invoice?.correo?.detalle
                  ? ` Último intento: ${invoice.correo.detalle}`
                  : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <input
            type="email"
            value={correoDestino}
            onChange={(event) => setCorreoDestino(event.target.value)}
            placeholder="correo@cliente.com"
            aria-label="Correo del destinatario"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={enviandoCorreo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={enviandoCorreo || !correoDestino.trim()}
              onClick={(event) => {
                event.preventDefault();
                void enviarCorreo();
              }}
            >
              {enviandoCorreo && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enviar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function MetricCard({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={highlight ? 'text-2xl font-bold text-primary' : 'text-2xl font-semibold'}>{value}</p>
      </CardContent>
    </Card>
  );
}

function TaxRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-4 rounded-md bg-muted/50 p-3">
      <span>{label}</span>
      <span className="font-semibold">{formatCurrency(value)}</span>
    </div>
  );
}
