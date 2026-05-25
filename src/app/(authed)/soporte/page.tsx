'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Clock, LifeBuoy, Loader2, Send, ShieldCheck } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useCompanyAccess } from '@/hooks/use-company-access';
import { useToast } from '@/hooks/use-toast';
import {
  SUPPORT_MODULES,
  SUPPORT_PRIORITIES,
  formatSlaRemaining,
  getSlaState,
  getSupportPriorityLabel,
  getSupportStatusLabel,
  getSupportSla,
  minutesBetween,
  type SupportPriority,
} from '@/lib/support';

type SupportEvent = {
  id: string;
  action: string;
  message: string;
  actorEmail?: string;
  createdAt?: string | null;
};

type SupportTicket = {
  id: string;
  moduleKey: string;
  moduleLabel: string;
  description: string;
  status: string;
  priority?: SupportPriority | string;
  priorityLabel?: string;
  solution?: string;
  reporterFirstName?: string;
  reporterLastName?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  responseStartedAt?: string | null;
  resolvedAt?: string | null;
  slaResponseDueAt?: string | null;
  slaResolutionDueAt?: string | null;
  events?: SupportEvent[];
};

function formatDate(value?: string | null) {
  if (!value) return 'Sin fecha';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  return date.toLocaleString('es-EC', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusClasses(status: string) {
  switch (status) {
    case 'resolved':
    case 'closed':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'in_progress':
      return 'border-blue-200 bg-blue-50 text-blue-700';
    default:
      return 'border-amber-200 bg-amber-50 text-amber-700';
  }
}

function slaClasses(state: string) {
  switch (state) {
    case 'overdue':
    case 'missed':
      return 'border-red-200 bg-red-50 text-red-700';
    case 'at_risk':
      return 'border-amber-200 bg-amber-50 text-amber-700';
    case 'met':
    case 'on_track':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    default:
      return 'border-muted bg-muted text-muted-foreground';
  }
}

function priorityClasses(priority?: string | null) {
  switch (String(priority || 'normal').toLowerCase()) {
    case 'critical':
      return 'border-red-200 bg-red-50 text-red-700';
    case 'high':
      return 'border-blue-900 bg-blue-950 text-white';
    case 'low':
      return 'border-yellow-200 bg-yellow-50 text-yellow-800';
    default:
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
}

function responseTimer(ticket: SupportTicket) {
  const createdAt = ticket.createdAt ? new Date(ticket.createdAt) : null;
  if (!createdAt || Number.isNaN(createdAt.getTime())) return 'Sin reloj';

  if (ticket.resolvedAt) {
    const resolvedAt = new Date(ticket.resolvedAt);
    return `${minutesBetween(createdAt, resolvedAt)} min hasta resolver`;
  }

  return `${minutesBetween(createdAt)} min abierto`;
}

export default function SoportePage() {
  const { user, userProfile } = useAuth();
  const { role } = useCompanyAccess();
  const { toast } = useToast();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    moduleKey: '',
    priority: 'normal' as SupportPriority,
    description: '',
  });

  const companyId = userProfile?.activeCompanyId || '';
  const isSuperAdmin = Boolean(
    userProfile?.isSuperAdmin ||
      userProfile?.adminPanelAccess ||
      userProfile?.isAdmin ||
      user?.email?.toLowerCase().endsWith('@contabflow.app')
  );
  const canOpenSupportInbox = isSuperAdmin || String(role || userProfile?.role || '').toLowerCase() === 'owner';

  const loadTickets = useCallback(async () => {
    if (!user || !companyId) {
      setTickets([]);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(`/api/support/tickets?companyId=${encodeURIComponent(companyId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudieron cargar los tickets.');
      setTickets((result?.tickets ?? []) as SupportTicket[]);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Soporte',
        description: error.message || 'No se pudieron cargar los tickets.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [companyId, toast, user]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const counters = useMemo(
    () => ({
      open: tickets.filter((ticket) => ticket.status === 'open').length,
      inProgress: tickets.filter((ticket) => ticket.status === 'in_progress').length,
      resolved: tickets.filter((ticket) => ['resolved', 'closed'].includes(ticket.status)).length,
    }),
    [tickets]
  );

  const submitTicket = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !companyId) return;

    setIsSubmitting(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...form,
          companyId,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo crear el ticket.');

      toast({
        title: 'Ticket generado',
        description: `Ticket ${result.ticketId} registrado con trazabilidad.`,
      });
      setForm({ firstName: '', lastName: '', moduleKey: '', priority: 'normal', description: '' });
      await loadTickets();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo generar el ticket',
        description: error.message || 'Intenta nuevamente.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex shrink-0 items-center justify-between border-b bg-card px-6 py-4">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div>
            <h1 className="font-headline text-2xl font-semibold text-foreground">Soporte</h1>
            <p className="text-sm text-muted-foreground">
              Genera tickets con trazabilidad sobre fallas o dudas dentro del sistema.
            </p>
          </div>
        </div>
        {canOpenSupportInbox ? (
          <Button asChild variant="outline">
            <Link href="/admin/soporte">Bandeja soporte</Link>
          </Button>
        ) : null}
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto grid max-w-6xl gap-6 xl:grid-cols-[420px_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <LifeBuoy className="h-5 w-5 text-primary" />
                Generar ticket
              </CardTitle>
              <CardDescription>
                Indica el formulario afectado y describe exactamente que esta fallando.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={submitTicket}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="firstName">Nombre</Label>
                    <Input
                      id="firstName"
                      value={form.firstName}
                      onChange={(event) => setForm((current) => ({ ...current, firstName: event.target.value }))}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName">Apellido</Label>
                    <Input
                      id="lastName"
                      value={form.lastName}
                      onChange={(event) => setForm((current) => ({ ...current, lastName: event.target.value }))}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Formulario o modulo</Label>
                  <Select
                    value={form.moduleKey}
                    onValueChange={(value) => setForm((current) => ({ ...current, moduleKey: value }))}
                    required
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona donde ocurre el problema" />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORT_MODULES.map((module) => (
                        <SelectItem key={module.key} value={module.key}>
                          {module.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Prioridad / SLA</Label>
                  <Select
                    value={form.priority}
                    onValueChange={(value) =>
                      setForm((current) => ({ ...current, priority: value as SupportPriority }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(SUPPORT_PRIORITIES).map(([value, config]) => (
                        <SelectItem key={value} value={value}>
                          {config.label} - resp. {Math.round(config.responseMinutes / 60)}h
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Badge variant="outline" className={priorityClasses(form.priority)}>
                    {getSupportPriorityLabel(form.priority)}
                  </Badge>
                  <p className="text-xs text-muted-foreground">
                    {getSupportSla(form.priority).description} Primera respuesta:{' '}
                    {getSupportSla(form.priority).responseMinutes < 60
                      ? `${getSupportSla(form.priority).responseMinutes} min`
                      : `${Math.round(getSupportSla(form.priority).responseMinutes / 60)} h`}
                    . Solucion objetivo:{' '}
                    {getSupportSla(form.priority).resolutionMinutes < 1440
                      ? `${Math.round(getSupportSla(form.priority).resolutionMinutes / 60)} h`
                      : `${Math.round(getSupportSla(form.priority).resolutionMinutes / 1440)} dias`}
                    .
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="description">Que esta fallando</Label>
                  <Textarea
                    id="description"
                    value={form.description}
                    onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                    placeholder="Ejemplo: en compras, al registrar pago combinado, el saldo queda en cero pero CxP muestra un centavo pendiente."
                    className="min-h-36"
                    required
                  />
                </div>

                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  Generar ticket
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardContent className="p-4">
                  <p className="text-sm text-muted-foreground">Abiertos</p>
                  <p className="text-2xl font-bold">{counters.open}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-sm text-muted-foreground">En revision</p>
                  <p className="text-2xl font-bold">{counters.inProgress}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-sm text-muted-foreground">Resueltos</p>
                  <p className="text-2xl font-bold">{counters.resolved}</p>
                </CardContent>
              </Card>
            </div>

            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : tickets.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center justify-center gap-3 p-10 text-center">
                  <ShieldCheck className="h-10 w-10 text-muted-foreground" />
                  <div>
                    <h2 className="font-semibold">Sin tickets registrados</h2>
                    <p className="text-sm text-muted-foreground">
                      Cuando generes un ticket, su historial aparecera aqui.
                    </p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {tickets.map((ticket) => (
                  <Card key={ticket.id}>
                    <CardContent className="space-y-4 p-4">
                      {(() => {
                        const responseSla = getSlaState(ticket.slaResponseDueAt, ticket.responseStartedAt);
                        const resolutionSla = getSlaState(ticket.slaResolutionDueAt, ticket.resolvedAt);

                        return (
                      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-semibold">{ticket.moduleLabel}</h2>
                            <Badge variant="outline" className={statusClasses(ticket.status)}>
                              {getSupportStatusLabel(ticket.status)}
                            </Badge>
                            <Badge variant="outline" className={priorityClasses(ticket.priority)}>
                              {getSupportPriorityLabel(ticket.priority)}
                            </Badge>
                            <Badge variant="outline" className={slaClasses(responseSla.state)}>
                              Respuesta: {responseSla.label} {formatSlaRemaining(responseSla.remainingMinutes)}
                            </Badge>
                            <Badge variant="outline" className={slaClasses(resolutionSla.state)}>
                              Solucion: {resolutionSla.label} {formatSlaRemaining(resolutionSla.remainingMinutes)}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">{ticket.description}</p>
                        </div>
                        <div className="shrink-0 text-sm text-muted-foreground">
                          <Clock className="mr-1 inline h-4 w-4" />
                          {responseTimer(ticket)}
                        </div>
                      </div>
                        );
                      })()}

                      {ticket.solution ? (
                        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                          <p className="font-semibold">Solucion documentada</p>
                          <p>{ticket.solution}</p>
                        </div>
                      ) : null}

                      <div className="border-t pt-3">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Trazabilidad
                        </p>
                        <div className="space-y-2">
                          {(ticket.events ?? []).map((event) => (
                            <div key={event.id} className="rounded-md bg-muted/50 p-2 text-sm">
                              <p>{event.message}</p>
                              <p className="text-xs text-muted-foreground">
                                {formatDate(event.createdAt)} {event.actorEmail ? `- ${event.actorEmail}` : ''}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
