import 'server-only';
import { adminDb, serverTimestamp } from './firebase-admin';
import { clean, isOpenTicket, type CompanyRow, type TicketRow } from './fase1';
import { notifyClientReply } from './email';
import type { InternalActor } from './internal-user';
import { sanitizeModuleOverrides } from './plan-matrix';

/** Lecturas/escrituras de Fase 1 sobre las mismas colecciones de la app principal. */
const iso = (v: any): string | null => (!v ? null : typeof v.toDate === 'function' ? v.toDate().toISOString() : typeof v === 'string' ? v : null);

function toTicket(id: string, d: Record<string, any>): TicketRow {
  return {
    id, number: clean(d.number) || id, subject: clean(d.subject), description: clean(d.description),
    status: clean(d.status) || 'open', priority: clean(d.priority) || 'normal',
    companyId: clean(d.companyId), companyName: clean(d.companyName), companyRuc: clean(d.companyRuc),
    moduleLabel: clean(d.moduleLabel), channel: clean(d.channel) || 'app',
    reporterFullName: clean(d.reporterFullName), reporterEmail: clean(d.reporterEmail),
    createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt), responseStartedAt: iso(d.responseStartedAt),
    resolvedAt: iso(d.resolvedAt), slaResponseDueAt: iso(d.slaResponseDueAt), slaResolutionDueAt: iso(d.slaResolutionDueAt),
    lastReplyBy: clean(d.lastReplyBy),
  };
}
function toCompany(id: string, d: Record<string, any>, ownerEmail = ''): CompanyRow {
  return {
    id, name: clean(d.name) || 'Empresa', legalName: clean(d.legalName), ruc: clean(d.ruc),
    plan: clean(d.plan), subscriptionStatus: clean(d.subscriptionStatus), status: clean(d.status) || 'active',
    ownerId: clean(d.ownerId), ownerEmail, planExpiresAt: iso(d.planExpiresAt), createdAt: iso(d.createdAt),
    isTestAccount: d.isTestAccount === true,
  };
}

export async function listTickets(limit = 200): Promise<TicketRow[]> {
  const snap = await adminDb().collection('support_tickets').limit(limit).get();
  return snap.docs.map((doc) => toTicket(doc.id, doc.data())).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function getTicketDetail(id: string) {
  const db = adminDb();
  const snap = await db.collection('support_tickets').doc(id).get();
  if (!snap.exists) return null;
  const raw = snap.data() || {};
  const ticket = { ...toTicket(id, raw), solution: clean(raw.solution), internalNotes: clean(raw.internalNotes), supportOwnerEmail: clean(raw.supportOwnerEmail), reporterFirstName: clean(raw.reporterFirstName) };
  const [eventsSnap, companySnap] = await Promise.all([
    db.collection('support_ticket_events').where('ticketId', '==', id).limit(200).get(),
    ticket.companyId ? db.collection('companies').doc(ticket.companyId).get() : Promise.resolve(null),
  ]);
  const events = eventsSnap.docs.map((doc) => { const e = doc.data(); return { id: doc.id, action: clean(e.action), visibility: clean(e.visibility), actorName: clean(e.actorName), actorEmail: clean(e.actorEmail), message: clean(e.message), status: clean(e.status), createdAt: iso(e.createdAt) }; })
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const company = companySnap?.exists ? toCompany(companySnap.id, companySnap.data() || {}) : null;
  return { ticket, events, company };
}

/** Responder / cambiar estado / prioridad, espejo del PUT de /api/admin/support de la app principal. */
export async function updateTicket(actor: InternalActor, id: string, input: { status: string; publicMessage?: string; solution?: string; internalNotes?: string; priority?: string }) {
  const db = adminDb();
  const ref = db.collection('support_tickets').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw Object.assign(new Error('Ticket no encontrado.'), { status: 404 });
  const ticket = snap.data() || {};
  const status = input.status;
  const publicMessage = clean(input.publicMessage).slice(0, 4000);
  const solution = clean(input.solution).slice(0, 4000);
  const now = serverTimestamp();
  const update: Record<string, unknown> = {
    status, solution, internalNotes: clean(input.internalNotes).slice(0, 4000),
    supportOwnerUid: actor.uid, supportOwnerEmail: actor.email, updatedAt: now,
  };
  const priority = clean(input.priority);
  const priorityChanged = Boolean(priority && priority !== ticket.priority);
  if (priority) Object.assign(update, { priority, priorityConfirmed: true, ...(priorityChanged ? { dueSoonNotifiedAt: null } : {}) });
  // Nota: al cambiar prioridad aquí no se recalculan los SLA (eso lo hace la bandeja actual
  // con horas hábiles); queda registrado el evento para trazabilidad.
  if (publicMessage) {
    update.lastReplyBy = 'support';
    if (!ticket.responseStartedAt) update.responseStartedAt = now;
    if (status === 'open') update.status = 'in_progress';
  }
  if (['resolved', 'closed'].includes(status) && !ticket.resolvedAt) update.resolvedAt = now;
  await ref.update(update);

  const actorFields = { actorUid: actor.uid, actorEmail: actor.email, actorName: actor.email };
  let email: Awaited<ReturnType<typeof notifyClientReply>> | null = null;
  if (priorityChanged) {
    await db.collection('support_ticket_events').add({ ticketId: id, companyId: ticket.companyId || null, action: 'priority_changed', ...actorFields, message: `Soporte ajustó la prioridad a ${priority}.`, priority, createdAt: now });
  }
  if (publicMessage) {
    const eventRef = db.collection('support_ticket_events').doc();
    await eventRef.set({ ticketId: id, companyId: ticket.companyId || null, action: 'support_reply', ...actorFields, message: publicMessage, status: update.status, createdAt: now });
    email = await notifyClientReply({ number: clean(ticket.number) || id, to: clean(ticket.reporterEmail), nombre: clean(ticket.reporterFirstName), mensaje: publicMessage, eventKey: eventRef.id });
  } else if (status !== ticket.status) {
    await db.collection('support_ticket_events').add({ ticketId: id, companyId: ticket.companyId || null, action: 'status_updated', ...actorFields, message: `Ticket actualizado a ${status}.`, status, solution: ['resolved', 'closed'].includes(status) ? solution : '', createdAt: now });
  }
  if (ticket.companyId) {
    await db.collection('companies').doc(String(ticket.companyId)).collection('auditoria').add({
      companyId: ticket.companyId, type: 'support', action: 'update_ticket', title: 'Ticket de soporte actualizado',
      description: `Ticket ${clean(ticket.number) || id} actualizado a ${String(update.status)} desde la app interna.`,
      createdBy: actor.uid, createdByEmail: actor.email, createdAt: now,
    }).catch(() => undefined);
  }
  return { status: String(update.status), email };
}

export async function listCompanies(limit = 300): Promise<CompanyRow[]> {
  const db = adminDb();
  const snap = await db.collection('companies').limit(limit).get();
  const ownerIds = [...new Set(snap.docs.map((d) => clean(d.data().ownerId)).filter(Boolean))];
  const owners = new Map<string, string>();
  await Promise.all(ownerIds.slice(0, 100).map(async (uid) => {
    const u = await db.collection('users').doc(uid).get().catch(() => null);
    if (u?.exists) owners.set(uid, clean(u.data()?.email));
  }));
  return snap.docs.map((doc) => toCompany(doc.id, doc.data(), owners.get(clean(doc.data().ownerId)) || ''))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function getCompany360(id: string) {
  const db = adminDb();
  const ref = db.collection('companies').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const raw = snap.data() || {};
  const [membersSnap, ticketsSnap, auditSnap] = await Promise.all([
    ref.collection('users').limit(100).get(),
    db.collection('support_tickets').where('companyId', '==', id).limit(50).get(),
    ref.collection('auditoria').limit(30).get().catch(() => null),
  ]);
  const members = await Promise.all(membersSnap.docs.map(async (doc) => {
    const m = doc.data();
    const u = await db.collection('users').doc(doc.id).get().catch(() => null);
    const ud = u?.data() || {};
    return { uid: doc.id, name: clean(ud.name) || clean(ud.email) || clean(m.email) || 'Usuario', email: clean(ud.email) || clean(m.email), role: clean(m.role) || 'accountant', status: clean(m.status), joinedAt: iso(m.joinedAt) };
  }));
  const tickets = ticketsSnap.docs.map((doc) => toTicket(doc.id, doc.data())).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const activity = (auditSnap?.docs || []).map((doc) => { const a = doc.data(); return { id: doc.id, title: clean(a.title) || clean(a.action), description: clean(a.description), type: clean(a.type), createdByEmail: clean(a.createdByEmail), createdAt: iso(a.createdAt) }; })
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 15);
  const owner = members.find((m) => m.uid === clean(raw.ownerId));
  const ownerCompaniesSnap = clean(raw.ownerId)
    ? await db.collection('companies').where('ownerId', '==', clean(raw.ownerId)).get().catch(() => null)
    : null;
  return {
    company: { ...toCompany(id, raw, owner?.email || ''), country: clean(raw.country), currency: clean(raw.currency), billingSource: clean(raw.billingSource), planActivatedAt: iso(raw.planActivatedAt), updatedAt: iso(raw.updatedAt), moduleOverrides: sanitizeModuleOverrides(raw.moduleOverrides), ownerCompanyCount: ownerCompaniesSnap ? ownerCompaniesSnap.size : null },
    members, tickets, openTickets: tickets.filter(isOpenTicket).length, activity,
  };
}

export async function panelCounts() {
  const [tickets, companies] = await Promise.all([listTickets(200), listCompanies(300)]);
  const open = tickets.filter(isOpenTicket);
  return {
    openTickets: open.length,
    unanswered: open.filter((t) => !t.responseStartedAt).length,
    companies: companies.length,
    trials: companies.filter((c) => c.plan === 'trial').length,
  };
}
