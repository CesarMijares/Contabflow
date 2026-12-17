import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';
import { formatTicketNumber, getSupportModuleLabel, getSupportPriorityLabel, minutesBetween, supportContact } from '@/lib/support';
import { sendEmail, escapeHtml } from '@/lib/email';
import { addBusinessMinutes, businessMinutesBetween, formatSupportTime, isWithinSupportHours, nextSupportOpening } from '@/lib/support-hours';
import type { NextRequest } from 'next/server';

export async function requireSupportAdmin(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    const error = new Error('No autorizado.');
    (error as Error & { status?: number }).status = 401;
    throw error;
  }

  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const user = await adminAuth.getUser(decoded.uid);
  const userSnap = await adminDb.collection('users').doc(decoded.uid).get();
  const profile = (userSnap.data() || {}) as Record<string, any>;

  if (
    profile.adminPanelAccess === true ||
    profile.isAdmin === true ||
    profile.isSuperAdmin === true ||
    isAdminPanelUser(user)
  ) {
    return {
      uid: decoded.uid,
      email: user.email || '',
      displayName: user.displayName || String(profile.name || profile.displayName || ''),
      profile,
      scopeCompanyId: null as string | null,
      isGlobalSupportAdmin: true,
    };
  }

  // Ítem 55: la bandeja (con notas internas y borradores de IA) es solo de soporte de la plataforma.
  // Antes el dueño de una empresa también entraba y veía las notas internas de sus tickets.
  const error = new Error('No tienes acceso al panel de soporte.');
  (error as Error & { status?: number }).status = 403;
  throw error;
}

export function serializeSupportTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

export function serializeSupportTicket(doc: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = doc.data();
  const createdAt = serializeSupportTimestamp(data.createdAt);
  const responseStartedAt = serializeSupportTimestamp(data.responseStartedAt);
  const resolvedAt = serializeSupportTimestamp(data.resolvedAt);
  const createdDate = createdAt ? new Date(createdAt) : null;

  return {
    id: doc.id,
    ...data,
    moduleLabel: data.moduleLabel || getSupportModuleLabel(data.moduleKey),
    createdAt,
    updatedAt: serializeSupportTimestamp(data.updatedAt),
    responseStartedAt,
    resolvedAt,
    slaResponseDueAt: serializeSupportTimestamp(data.slaResponseDueAt),
    slaResolutionDueAt: serializeSupportTimestamp(data.slaResolutionDueAt),
    elapsedMinutes: createdDate && !resolvedAt ? minutesBetween(createdDate) : data.elapsedMinutes || 0,
  };
}

export function serializeSupportEvent(doc: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = doc.data();
  return {
    id: doc.id,
    ...data,
    createdAt: serializeSupportTimestamp(data.createdAt),
  };
}

export async function createSupportEvent(data: Record<string, unknown>) {
  await adminDb.collection('support_ticket_events').add({
    ...data,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

// ---------------------------------------------------------------------------------------------
// Canal de soporte (ítem 55): numeración, vista del cliente, adjuntos y avisos por correo.


/** Campos internos que el cliente nunca ve. */
const INTERNAL_FIELDS = ['internalNotes', 'aiSupportDraft', 'aiSupportDraftAt', 'aiSupportDraftBy', 'supportOwnerUid', 'supportOwnerEmail', 'dueSoonNotifiedAt'];
const PUBLIC_EVENT_ACTIONS = new Set(['created', 'status_updated', 'support_reply', 'client_reply', 'client_resolved', 'priority_changed']);

export function serializeTicketForClient(doc: FirebaseFirestore.QueryDocumentSnapshot) {
  const t = serializeSupportTicket(doc) as Record<string, unknown>;
  for (const k of INTERNAL_FIELDS) delete t[k];
  return t;
}

export function publicEvents<T extends { action?: unknown; visibility?: unknown }>(events: T[]) {
  return events.filter((e) => e.visibility !== 'internal' && PUBLIC_EVENT_ACTIONS.has(String(e.action)));
}

/** Siguiente número SOP-0001… en una transacción. */
export async function nextTicketNumber() {
  const ref = adminDb.collection('support_counters').doc('tickets');
  const n = await adminDb.runTransaction(async (tx) => {
    const actual = Number((await tx.get(ref)).data()?.value) || 0;
    tx.set(ref, { value: actual + 1, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return actual + 1;
  });
  return formatTicketNumber(n);
}

/** Plazos de respuesta y solución desde la hora en que llegó el caso. */
export function slaDueDates(arrivedAt: Date, sla: { responseMinutes: number; resolutionMinutes: number }) {
  return {
    slaResponseDueAt: admin.firestore.Timestamp.fromDate(addBusinessMinutes(arrivedAt, sla.responseMinutes)),
    slaResolutionDueAt: admin.firestore.Timestamp.fromDate(addBusinessMinutes(arrivedAt, sla.resolutionMinutes)),
  };
}

/** Adjuntos: solo archivos de la carpeta de soporte de la misma empresa. */
export function cleanAttachments(value: unknown, companyId: string): { pathname: string; name: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 5)
    .map((a: any) => ({ pathname: String(a?.pathname ?? '').trim(), name: String(a?.name ?? '').trim().slice(0, 120) }))
    .filter((a) => a.pathname.startsWith(`company-assets/${companyId}/soporte/`) && !/\.\.|\\/.test(a.pathname))
    .map((a) => ({ ...a, name: a.name || a.pathname.split('/').pop()! }));
}

const appUrl = () => String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://contabflow.vercel.app').replace(/\/$/, '');
/** App interna del equipo: la bandeja de soporte ya no vive en /admin de esta app. */
const internalAppUrl = () => String(process.env.ADMIN_APP_URL || 'https://admin.iatalenthub.com').replace(/\/$/, '');
/** Bandeja de soporte (puede ser distinta del correo público). */
const supportInbox = () => String(process.env.SUPPORT_NOTIFY_EMAIL || supportContact().email).trim();

function layout(body: string) {
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#0f172a;max-width:560px">${body}<p style="color:#64748b;font-size:12px;margin-top:24px">ContabFlow · Soporte · lunes a viernes de 8:30 a 17:30 (Ecuador)</p></div>`;
}

/** Aviso a soporte de un ticket nuevo. Nunca lanza. */
export async function notifySupportNewTicket(t: {
  id: string;
  number: string;
  priority: string;
  companyName: string;
  moduleLabel: string;
  subject: string;
  description: string;
  reporterEmail: string;
  channel: string;
  responseDue: Date;
}) {
  const prioridad = getSupportPriorityLabel(t.priority);
  const vence = formatSupportTime(t.responseDue);
  const html = layout(
    `<p><b>Nuevo ticket ${escapeHtml(prioridad.toLowerCase())}</b> (${escapeHtml(t.channel)}). Primera respuesta antes de <b>${escapeHtml(vence)}</b>.</p>
     <p>Empresa: ${escapeHtml(t.companyName)}<br>Módulo: ${escapeHtml(t.moduleLabel)}<br>Usuario: ${escapeHtml(t.reporterEmail || '—')}</p>
     <p>«${escapeHtml(t.description.slice(0, 600))}»</p>
     <p><a href="${internalAppUrl()}/soporte">Abrir en la bandeja</a></p>`
  );
  return sendEmail({
    to: supportInbox(),
    subject: `[${t.number}] ${prioridad} · ${t.companyName} · ${t.subject}`.slice(0, 180),
    html,
    text: `Nuevo ticket ${t.number} (${prioridad}). Responder antes de ${vence}. ${t.companyName}: ${t.description.slice(0, 400)}`,
    replyTo: t.reporterEmail || undefined,
    idempotencyKey: `soporte-nuevo-${t.id}`,
  }).catch((error) => ({ status: 'error' as const, error: String(error) }));
}

/** Aviso al cliente de que soporte le respondió. Nunca lanza. */
export async function notifyClientReply(t: { id: string; number: string; to: string; nombre: string; mensaje: string; eventKey: string }) {
  const html = layout(
    `<p>Hola ${escapeHtml(t.nombre || '')}, tenemos una respuesta a tu caso <b>${escapeHtml(t.number)}</b>:</p>
     <blockquote style="border-left:3px solid #cbd5e1;margin:0;padding-left:12px">${escapeHtml(t.mensaje).replace(/\n/g, '<br>')}</blockquote>
     <p><a href="${appUrl()}/soporte">Ver y responder en ContabFlow</a></p>
     <p style="color:#64748b;font-size:12px">Por seguridad, nunca te pediremos tu contraseña ni la clave de tu firma electrónica.</p>`
  );
  return sendEmail({
    to: t.to,
    subject: `[${t.number}] Te respondimos`,
    html,
    text: `Respuesta a tu caso ${t.number}: ${t.mensaje}\n\nVer en ${appUrl()}/soporte`,
    replyTo: supportContact().email,
    idempotencyKey: `soporte-respuesta-${t.eventKey}`,
  }).catch((error) => ({ status: 'error' as const, error: String(error) }));
}

/** Mensaje para el cliente al crear el ticket: plazo y si está fuera de horario. */
export function creationNotice(createdAt: Date, responseDue: Date) {
  if (isWithinSupportHours(createdAt)) return `Te respondemos antes de ${formatSupportTime(responseDue, createdAt)}.`;
  return `Estamos fuera de horario. Lo atendemos desde ${formatSupportTime(nextSupportOpening(createdAt), createdAt)}; primera respuesta antes de ${formatSupportTime(responseDue, createdAt)}.`;
}

/**
 * Recordatorio «por vencer»: tickets sin primera respuesta a los que les quedan 30 minutos hábiles
 * o menos. Un aviso por ticket. Lo llama el cron cada 15 minutos.
 */
export async function remindDueSoonTickets(now: Date = new Date()) {
  const snap = await adminDb.collection('support_tickets').where('status', '==', 'open').limit(200).get();
  let enviados = 0;
  for (const doc of snap.docs) {
    const t = doc.data();
    if (t.responseStartedAt || t.dueSoonNotifiedAt || !t.slaResponseDueAt) continue;
    const due: Date = typeof t.slaResponseDueAt.toDate === 'function' ? t.slaResponseDueAt.toDate() : new Date(t.slaResponseDueAt);
    if (businessMinutesBetween(now, due) > 30) continue;
    const vencido = due.getTime() <= now.getTime();
    await sendEmail({
      to: supportInbox(),
      subject: `[${t.number || doc.id}] ${vencido ? 'Plazo vencido' : 'Por vencer'} · ${t.companyName || ''}`.slice(0, 180),
      html: layout(`<p>El ticket <b>${escapeHtml(t.number || doc.id)}</b> (${escapeHtml(getSupportPriorityLabel(t.priority))}) ${vencido ? 'ya venció' : `vence ${escapeHtml(formatSupportTime(due, now))}`} sin primera respuesta.</p><p><a href="${internalAppUrl()}/soporte">Abrir en la bandeja</a></p>`),
      text: `El ticket ${t.number || doc.id} ${vencido ? 'venció' : 'está por vencer'} sin respuesta.`,
      idempotencyKey: `soporte-vence-${doc.id}`,
    }).catch(() => undefined);
    await doc.ref.update({ dueSoonNotifiedAt: admin.firestore.FieldValue.serverTimestamp() });
    enviados += 1;
  }
  return enviados;
}
