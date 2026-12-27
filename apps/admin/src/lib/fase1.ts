/** Lógica pura de Fase 1 (soporte y empresas), espejo de src/lib/support.ts de la app principal. */
export const TICKET_STATUS = { open: 'Abierto', in_progress: 'En revisión', resolved: 'Resuelto', closed: 'Cerrado' } as const;
export type TicketStatus = keyof typeof TICKET_STATUS;
export const TICKET_PRIORITIES = { low: 'Baja', normal: 'Normal', high: 'Alta', critical: 'Crítica' } as const;
export type TicketPriority = keyof typeof TICKET_PRIORITIES;
export const PLAN_LABELS: Record<string, string> = { trial: 'Prueba (trial)', basic: 'Básico', pro: 'Profesional', enterprise: 'Empresarial' };
export const SUBSCRIPTION_LABELS: Record<string, string> = { trialing: 'En prueba', active: 'Activa', past_due: 'Pago vencido', canceled: 'Cancelada', inactive: 'Inactiva' };
export const COMPANY_ROLE_LABELS: Record<string, string> = { owner: 'Dueño', admin: 'Administrador', accountant: 'Contador', contador: 'Contador', auxiliar_contable: 'Auxiliar contable', auxiliar: 'Auxiliar contable', vendedor: 'Vendedor' };

export const clean = (v: unknown) => String(v ?? '').trim();
export const isTicketStatus = (v: unknown): v is TicketStatus => clean(v) in TICKET_STATUS;
export const isTicketPriority = (v: unknown): v is TicketPriority => clean(v) in TICKET_PRIORITIES;
export const statusLabel = (v: unknown) => TICKET_STATUS[isTicketStatus(v) ? v : 'open'];
export const priorityLabel = (v: unknown) => TICKET_PRIORITIES[isTicketPriority(v) ? v : 'normal'];
export const planLabel = (v: unknown) => PLAN_LABELS[clean(v).toLowerCase()] || clean(v) || 'Sin plan';
export const subscriptionLabel = (v: unknown) => SUBSCRIPTION_LABELS[clean(v).toLowerCase()] || clean(v) || '—';
export const companyRoleLabel = (v: unknown) => COMPANY_ROLE_LABELS[clean(v).toLowerCase()] || clean(v) || '—';

export type TicketRow = {
  id: string; number: string; subject: string; description: string; status: string; priority: string;
  companyId: string; companyName: string; companyRuc: string; moduleLabel: string; channel: string;
  reporterFullName: string; reporterEmail: string; createdAt: string | null; updatedAt: string | null;
  responseStartedAt: string | null; resolvedAt: string | null;
  slaResponseDueAt: string | null; slaResolutionDueAt: string | null; lastReplyBy: string;
};
export type CompanyRow = {
  id: string; name: string; legalName: string; ruc: string; plan: string; subscriptionStatus: string;
  status: string; ownerId: string; ownerEmail: string; planExpiresAt: string | null; createdAt: string | null;
  isTestAccount: boolean;
};

const norm = (v: unknown) => clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function filterTickets(tickets: TicketRow[], f: { status?: string; priority?: string; q?: string }) {
  const q = norm(f.q);
  return tickets.filter((t) =>
    (!f.status || t.status === f.status) &&
    (!f.priority || t.priority === f.priority) &&
    (!q || [t.number, t.subject, t.companyName, t.companyRuc, t.reporterEmail, t.reporterFullName, t.moduleLabel].some((x) => norm(x).includes(q))),
  );
}
export function filterCompanies(companies: CompanyRow[], q?: string) {
  const needle = norm(q);
  if (!needle) return companies;
  return companies.filter((c) => [c.name, c.legalName, c.ruc, c.ownerEmail, c.plan].some((x) => norm(x).includes(needle)));
}

export function slaState(dueAt: string | null, completedAt: string | null, now = new Date()) {
  if (!dueAt) return { state: 'unknown', label: 'SLA sin fecha' };
  const due = new Date(dueAt).getTime();
  if (Number.isNaN(due)) return { state: 'unknown', label: 'SLA sin fecha' };
  if (completedAt) {
    const done = new Date(completedAt).getTime();
    return done <= due ? { state: 'met', label: 'SLA cumplido' } : { state: 'missed', label: 'SLA vencido' };
  }
  const mins = Math.floor((due - now.getTime()) / 60000);
  if (mins < 0) return { state: 'overdue', label: `SLA vencido hace ${fmtMins(-mins)}` };
  if (mins <= 60) return { state: 'at_risk', label: `SLA por vencer (${fmtMins(mins)})` };
  return { state: 'on_track', label: `SLA en tiempo (${fmtMins(mins)})` };
}
const fmtMins = (m: number) => (m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

export function formatDate(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}
export const isOpenTicket = (t: { status: string }) => !['resolved', 'closed'].includes(t.status);
