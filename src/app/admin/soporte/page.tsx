'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, Loader2, RefreshCw, ShieldAlert, TicketCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { SUPPORT_STATUS, getSupportStatusLabel, minutesBetween, type SupportStatus } from '@/lib/support';

type SupportEvent = {
  id: string;
  action: string;
  message: string;
  actorEmail?: string;
  createdAt?: string | null;
};

type SupportTicket = {
  id: string;
  companyId: string;
  companyName?: string;
  moduleLabel: string;
  description: string;
  status: SupportStatus;
  priority?: string;
  reporterFullName?: string;
  reporterEmail?: string;
  solution?: string;
  internalNotes?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  responseStartedAt?: string | null;
  resolvedAt?: string | null;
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

function timerLabel(ticket: SupportTicket) {
  const createdAt = ticket.createdAt ? new Date(ticket.createdAt) : null;
  if (!createdAt || Number.isNaN(createdAt.getTime())) return 'Sin reloj';

  if (ticket.resolvedAt) {
    return `${minutesBetween(createdAt, new Date(ticket.resolvedAt))} min hasta solucion`;
  }

  if (ticket.responseStartedAt) {
    return `${minutesBetween(new Date(ticket.responseStartedAt))} min en revision`;
  }

  return `${minutesBetween(createdAt)} min esperando primera respuesta`;
}

export default function AdminSoportePage() {
  const { user, isLoading } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { status: SupportStatus; solution: string; internalNotes: string; publicMessage: string }>>({});

  const loadTickets = useCallback(async () => {
    if (!user) return;

    setLoading(true);
    try {
      const token = await user.getIdToken();
      const suffix = statusFilter !== 'all' ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const response = await fetch(`/api/admin/support${suffix}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo cargar soporte.');
      const nextTickets = (result?.tickets ?? []) as SupportTicket[];
      setTickets(nextTickets);
      setDrafts((current) => {
        const next = { ...current };
        nextTickets.forEach((ticket) => {
          if (!next[ticket.id]) {
            next[ticket.id] = {
              status: ticket.status || 'open',
              solution: ticket.solution || '',
              internalNotes: ticket.internalNotes || '',
              publicMessage: '',
            };
          }
        });
        return next;
      });
    } catch (error: any) {
      if (String(error.message || '').includes('No tienes acceso')) {
        router.replace('/dashboard');
      }
      toast({
        variant: 'destructive',
        title: 'Soporte',
        description: error.message || 'No se pudo cargar soporte.',
      });
    } finally {
      setLoading(false);
    }
  }, [router, statusFilter, toast, user]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push('/login');
      return;
    }

    if (user) {
      void loadTickets();
    }
  }, [isLoading, loadTickets, router, user]);

  const counters = useMemo(
    () => ({
      open: tickets.filter((ticket) => ticket.status === 'open').length,
      inProgress: tickets.filter((ticket) => ticket.status === 'in_progress').length,
      resolved: tickets.filter((ticket) => ['resolved', 'closed'].includes(ticket.status)).length,
    }),
    [tickets]
  );

  const updateDraft = (
    ticketId: string,
    field: 'status' | 'solution' | 'internalNotes' | 'publicMessage',
    value: string
  ) => {
    setDrafts((current) => ({
      ...current,
      [ticketId]: {
        status: current[ticketId]?.status || 'open',
        solution: current[ticketId]?.solution || '',
        internalNotes: current[ticketId]?.internalNotes || '',
        publicMessage: current[ticketId]?.publicMessage || '',
        [field]: value,
      },
    }));
  };

  const saveTicket = async (ticketId: string) => {
    if (!user) return;
    const draft = drafts[ticketId];
    if (!draft) return;

    setSubmitting(ticketId);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/admin/support', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ticketId,
          ...draft,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo actualizar el ticket.');

      toast({
        title: 'Ticket actualizado',
        description: 'La trazabilidad de soporte fue registrada.',
      });
      await loadTickets();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo actualizar',
        description: error.message || 'Intenta nuevamente.',
      });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card px-6 py-5">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">Panel administrativo</p>
            <h1 className="font-headline text-2xl font-semibold">Soporte y tickets</h1>
            <p className="text-sm text-muted-foreground">
              Bandeja central de incidentes con tiempo de respuesta, solucion y trazabilidad.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {Object.entries(SUPPORT_STATUS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" onClick={() => void loadTickets()}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Actualizar
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-6">
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-sm text-muted-foreground">Abiertos</p>
                <p className="text-2xl font-bold">{counters.open}</p>
              </div>
              <ShieldAlert className="h-6 w-6 text-amber-500" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-sm text-muted-foreground">En revision</p>
                <p className="text-2xl font-bold">{counters.inProgress}</p>
              </div>
              <Clock className="h-6 w-6 text-blue-500" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-sm text-muted-foreground">Resueltos</p>
                <p className="text-2xl font-bold">{counters.resolved}</p>
              </div>
              <TicketCheck className="h-6 w-6 text-emerald-500" />
            </CardContent>
          </Card>
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        ) : tickets.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center text-sm text-muted-foreground">
              No hay tickets para el filtro seleccionado.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {tickets.map((ticket) => {
              const draft = drafts[ticket.id] || {
                status: ticket.status || 'open',
                solution: ticket.solution || '',
                internalNotes: ticket.internalNotes || '',
                publicMessage: '',
              };

              return (
                <Card key={ticket.id}>
                  <CardHeader>
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-lg">{ticket.moduleLabel}</CardTitle>
                          <Badge variant="outline" className={statusClasses(ticket.status)}>
                            {getSupportStatusLabel(ticket.status)}
                          </Badge>
                          <Badge variant="secondary">{ticket.priority || 'normal'}</Badge>
                        </div>
                        <CardDescription>
                          {ticket.companyName || ticket.companyId} - {ticket.reporterFullName || 'Usuario'} -{' '}
                          {ticket.reporterEmail || 'sin correo'}
                        </CardDescription>
                      </div>
                      <div className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
                        <Clock className="mr-1 inline h-4 w-4" />
                        {timerLabel(ticket)}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-5 xl:grid-cols-[1fr_420px]">
                    <div className="space-y-4">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Problema reportado
                        </p>
                        <p className="mt-1 rounded-md border bg-muted/30 p-3 text-sm">{ticket.description}</p>
                      </div>

                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Trazabilidad
                        </p>
                        <div className="space-y-2">
                          {(ticket.events ?? []).map((event) => (
                            <div key={event.id} className="rounded-md border p-3 text-sm">
                              <p>{event.message}</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {formatDate(event.createdAt)} {event.actorEmail ? `- ${event.actorEmail}` : ''}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-md border bg-card p-4">
                      <div className="space-y-2">
                        <p className="text-sm font-medium">Estado</p>
                        <Select
                          value={draft.status}
                          onValueChange={(value) => updateDraft(ticket.id, 'status', value)}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(SUPPORT_STATUS).map(([value, label]) => (
                              <SelectItem key={value} value={value}>
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <p className="text-sm font-medium">Mensaje publico para el cliente</p>
                        <Textarea
                          value={draft.publicMessage}
                          onChange={(event) => updateDraft(ticket.id, 'publicMessage', event.target.value)}
                          placeholder="Ejemplo: Se inicio revision del caso y se esta validando el saldo contra CxP."
                        />
                      </div>

                      <div className="space-y-2">
                        <p className="text-sm font-medium">Solucion documentada</p>
                        <Textarea
                          value={draft.solution}
                          onChange={(event) => updateDraft(ticket.id, 'solution', event.target.value)}
                          placeholder="Describe la causa, correccion aplicada y validacion realizada."
                          className="min-h-28"
                        />
                      </div>

                      <div className="space-y-2">
                        <p className="text-sm font-medium">Notas internas</p>
                        <Textarea
                          value={draft.internalNotes}
                          onChange={(event) => updateDraft(ticket.id, 'internalNotes', event.target.value)}
                          placeholder="Notas tecnicas internas, no visibles como solucion principal."
                        />
                      </div>

                      <Button className="w-full" onClick={() => void saveTicket(ticket.id)} disabled={submitting === ticket.id}>
                        {submitting === ticket.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Guardar respuesta
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
