import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyRole, type ApiRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import {
  cleanAttachments,
  createSupportEvent,
  creationNotice,
  nextTicketNumber,
  notifySupportNewTicket,
  publicEvents,
  serializeSupportEvent,
  serializeTicketForClient,
  slaDueDates,
} from '@/lib/support-admin';
import {
  getSupportModuleLabel,
  getSupportSla,
  parseImpactAnswers,
  proposePriority,
  SUPPORT_MODULES,
} from '@/lib/support';
import { addBusinessMinutes } from '@/lib/support-hours';

/**
 * Tickets de soporte de la empresa (ítem 55, prototipo p55).
 * GET ?companyId=… : tickets de la empresa con su conversación pública (sin notas internas).
 * POST: crea un ticket. La prioridad la proponen las tres preguntas de impacto; soporte la confirma.
 * PATCH { action: 'reply' | 'resolve' | 'reopen' | 'rate', ticketId, message?, attachments?, rating? }: el cliente responde, cierra, reabre o califica (M-30).
 */

const clean = (value: unknown) => String(value ?? '').trim();
const ROLES: ApiRole[] = ['owner', 'admin', 'accountant', 'contador'];

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw Object.assign(new Error('No autorizado.'), { status: 401 });
  }
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  const user = await adminAuth.getUser(decoded.uid);
  const profileSnap = await adminDb.collection('users').doc(decoded.uid).get();
  return {
    uid: decoded.uid,
    email: user.email || clean(profileSnap.data()?.email),
    displayName: user.displayName || clean(profileSnap.data()?.displayName || profileSnap.data()?.name),
    profile: profileSnap.data() || {},
  };
}

async function loadEvents(ticketIds: string[]) {
  const eventsByTicket: Record<string, any[]> = {};
  await Promise.all(
    ticketIds.map(async (ticketId) => {
      const snapshot = await adminDb.collection('support_ticket_events').where('ticketId', '==', ticketId).limit(200).get();
      eventsByTicket[ticketId] = publicEvents(snapshot.docs.map(serializeSupportEvent) as any[]).sort((a: any, b: any) =>
        String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      );
    })
  );
  return eventsByTicket;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  const status = Number(error?.status);
  if (status >= 400 && status < 500) return NextResponse.json({ error: error.message }, { status });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    const { uid } = await requireUser(request);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await requireCompanyRole(companyId, uid, ROLES, 'Tu rol no permite consultar tickets de soporte.');

    const snapshot = await adminDb.collection('support_tickets').where('companyId', '==', companyId).limit(50).get();
    const tickets = snapshot.docs
      .map(serializeTicketForClient)
      .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const eventsByTicket = await loadEvents(tickets.map((ticket: any) => ticket.id));

    return NextResponse.json({
      tickets: tickets.map((ticket: any) => ({ ...ticket, events: eventsByTicket[ticket.id] || [] })),
      modules: SUPPORT_MODULES,
    });
  } catch (error: any) {
    return failure(error, 'No se pudieron cargar los tickets.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const { uid, email, displayName, profile } = await requireUser(request);
    await enforceRateLimit('support', uid);
    const body = await request.json();
    const companyId = clean(body.companyId || profile.activeCompanyId);
    const firstName = clean(body.firstName).slice(0, 60);
    const lastName = clean(body.lastName).slice(0, 60);
    const moduleKey = clean(body.moduleKey);
    const subject = clean(body.subject).slice(0, 140);
    const description = clean(body.description).slice(0, 4000);
    const impacto = parseImpactAnswers(body.impact);

    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await requireCompanyRole(companyId, uid, ROLES, 'Tu rol no permite crear tickets de soporte.');

    if (!firstName || !lastName) return NextResponse.json({ error: 'Nombre y apellido son obligatorios.' }, { status: 400 });
    if (!moduleKey) return NextResponse.json({ error: 'Selecciona dónde ocurre el problema.' }, { status: 400 });
    if (subject.length < 4) return NextResponse.json({ error: 'Escribe un asunto corto.' }, { status: 400 });
    if (description.length < 12) return NextResponse.json({ error: 'Describe el problema con más detalle.' }, { status: 400 });
    if (!impacto) return NextResponse.json({ error: 'Responde las tres preguntas para ordenar tu caso.' }, { status: 400 });

    const companySnap = await adminDb.collection('companies').doc(companyId).get();
    if (!companySnap.exists) return NextResponse.json({ error: 'Empresa no encontrada.' }, { status: 404 });

    const company = companySnap.data() || {};
    const priority = proposePriority(impacto);
    const sla = getSupportSla(priority);
    const createdAt = new Date();
    const responseDue = addBusinessMinutes(createdAt, sla.responseMinutes);
    const number = await nextTicketNumber();
    const ticketRef = adminDb.collection('support_tickets').doc();
    const now = admin.firestore.FieldValue.serverTimestamp();
    const reporterFullName = `${firstName} ${lastName}`.trim();
    const attachments = cleanAttachments(body.attachments, companyId);
    const moduleLabel = getSupportModuleLabel(moduleKey);

    await ticketRef.set({
      number,
      companyId,
      companyName: clean(company.name),
      companyRuc: clean(company.ruc),
      channel: 'app',
      moduleKey,
      moduleLabel,
      subject,
      description,
      attachments,
      impact: impacto,
      reporterFirstName: firstName,
      reporterLastName: lastName,
      reporterFullName,
      reporterEmail: email,
      reporterUid: uid,
      reporterDisplayName: displayName,
      status: 'open',
      priority,
      proposedPriority: priority,
      priorityConfirmed: false,
      priorityLabel: sla.label,
      responseSlaMinutes: sla.responseMinutes,
      resolutionSlaMinutes: sla.resolutionMinutes,
      arrivedAt: admin.firestore.Timestamp.fromDate(createdAt),
      ...slaDueDates(createdAt, sla),
      supportOwnerUid: null,
      supportOwnerEmail: null,
      responseStartedAt: null,
      lastReplyBy: 'client',
      resolvedAt: null,
      solution: '',
      internalNotes: '',
      createdAt: now,
      updatedAt: now,
    });

    await createSupportEvent({
      ticketId: ticketRef.id,
      companyId,
      action: 'created',
      actorUid: uid,
      actorEmail: email,
      actorName: reporterFullName,
      message: description,
      attachments,
      status: 'open',
      priority,
    });

    await adminDb.collection('companies').doc(companyId).collection('auditoria').add({
      companyId,
      type: 'support',
      action: 'create_ticket',
      title: 'Ticket de soporte creado',
      description: `Se creó el ticket ${number} para ${moduleLabel}.`,
      createdBy: uid,
      createdByEmail: email,
      createdAt: now,
    });

    await notifySupportNewTicket({
      id: ticketRef.id,
      number,
      priority,
      companyName: clean(company.name) || companyId,
      moduleLabel,
      subject,
      description,
      reporterEmail: email,
      channel: 'App',
      responseDue,
    });

    return NextResponse.json({ ticketId: ticketRef.id, number, priority, aviso: creationNotice(createdAt, responseDue) });
  } catch (error: any) {
    return failure(error, 'No se pudo crear el ticket.');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { uid, email, displayName } = await requireUser(request);
    await enforceRateLimit('supportReply', uid);
    const body = await request.json();
    const ticketId = clean(body.ticketId);
    const action = clean(body.action);
    if (!ticketId) return NextResponse.json({ error: 'Ticket obligatorio.' }, { status: 400 });

    const ticketRef = adminDb.collection('support_tickets').doc(ticketId);
    const snap = await ticketRef.get();
    if (!snap.exists) return NextResponse.json({ error: 'Ticket no encontrado.' }, { status: 404 });
    const ticket = snap.data() || {};
    const companyId = clean(ticket.companyId);
    await requireCompanyRole(companyId, uid, ROLES, 'Tu rol no permite responder tickets de soporte.');
    if (['closed'].includes(String(ticket.status)) && action !== 'rate') return NextResponse.json({ error: 'El ticket está cerrado.' }, { status: 409 });
    const now = admin.firestore.FieldValue.serverTimestamp();

    if (action === 'reply') {
      const message = clean(body.message).slice(0, 4000);
      if (message.length < 2) return NextResponse.json({ error: 'Escribe tu respuesta.' }, { status: 400 });
      const attachments = cleanAttachments(body.attachments, companyId);
      // Si estaba resuelto y el cliente vuelve a escribir, se reabre.
      const reabre = ticket.status === 'resolved';
      await ticketRef.update({ lastReplyBy: 'client', updatedAt: now, ...(reabre ? { status: 'in_progress', resolvedAt: null } : {}) });
      await createSupportEvent({
        ticketId,
        companyId,
        action: 'client_reply',
        actorUid: uid,
        actorEmail: email,
        actorName: displayName || email,
        message,
        attachments,
      });
      return NextResponse.json({ ok: true, reabierto: reabre });
    }

    if (action === 'resolve') {
      if (ticket.status === 'resolved') return NextResponse.json({ ok: true });
      await ticketRef.update({
        status: 'resolved',
        resolvedAt: now,
        resolvedBy: 'client',
        solution: clean(ticket.solution) || 'El cliente indicó que quedó resuelto.',
        updatedAt: now,
      });
      await createSupportEvent({ ticketId, companyId, action: 'client_resolved', actorUid: uid, actorEmail: email, actorName: displayName || email, message: 'Marcado como resuelto por el cliente.', status: 'resolved' });
      return NextResponse.json({ ok: true });
    }

    if (action === 'reopen') {
      if (ticket.status !== 'resolved') return NextResponse.json({ error: 'Solo se puede reabrir un ticket resuelto.' }, { status: 409 });
      await ticketRef.update({ status: 'in_progress', resolvedAt: null, reopenedAt: now, updatedAt: now });
      await createSupportEvent({ ticketId, companyId, action: 'client_reopened', actorUid: uid, actorEmail: email, actorName: displayName || email, message: clean(body.message).slice(0, 4000) || 'El cliente reabrió el ticket: el problema volvió.', status: 'in_progress' });
      return NextResponse.json({ ok: true, reabierto: true });
    }

    if (action === 'rate') {
      const rating = Math.round(Number(body.rating));
      if (!(rating >= 1 && rating <= 5)) return NextResponse.json({ error: 'Califica de 1 a 5.' }, { status: 400 });
      if (!['resolved', 'closed'].includes(String(ticket.status))) return NextResponse.json({ error: 'Califica cuando el ticket esté resuelto.' }, { status: 409 });
      const comentario = clean(body.message).slice(0, 1000);
      await ticketRef.update({ satisfaccion: { rating, comentario, at: now, by: uid }, updatedAt: now });
      await createSupportEvent({ ticketId, companyId, action: 'client_rated', actorUid: uid, actorEmail: email, actorName: displayName || email, message: `Calificación ${rating}/5${comentario ? `: ${comentario}` : ''}` });
      return NextResponse.json({ ok: true, rating });
    }

    return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 });
  } catch (error: any) {
    return failure(error, 'No se pudo actualizar el ticket.');
  }
}
