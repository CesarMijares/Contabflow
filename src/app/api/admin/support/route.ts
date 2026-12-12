import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import admin from 'firebase-admin';
import { analyzeSupportTicket } from '@/ai/flows/support-ticket-agent';
import { adminDb } from '@/lib/firebase-admin';
import {
  createSupportEvent,
  nextTicketNumber,
  notifyClientReply,
  notifySupportNewTicket,
  requireSupportAdmin,
  serializeSupportEvent,
  serializeSupportTicket,
  slaDueDates,
} from '@/lib/support-admin';
import {
  getSupportModuleLabel,
  getSupportSla,
  getSupportStatusLabel,
  minutesBetween,
  normalizeSupportPriority,
  SUPPORT_CHANNELS,
  SUPPORT_PRIORITIES,
  type SupportStatus,
} from '@/lib/support';
import { addBusinessMinutes, businessMinutesBetween, HOLIDAYS_LOADED_UNTIL } from '@/lib/support-hours';
import { hoyEcuador } from '@/lib/fecha-ecuador';

/**
 * Bandeja de soporte (ítem 55, prototipo p55). Solo administradores de la plataforma.
 * GET: tickets con su conversación completa (incluye notas internas) e indicadores de plazo.
 * POST action=AI_TRIAGE: borrador con IA (no cuenta como respuesta al cliente).
 * POST action=MANUAL_CASE: registra un caso que llegó por WhatsApp, correo o llamada, con la hora real.
 * PUT: cambia estado o prioridad (el plazo se recalcula desde que llegó), responde al cliente
 *      (le llega por correo) y guarda notas internas.
 */

const clean = (value: unknown) => String(value ?? '').trim();
const ALLOWED_STATUS = new Set(['open', 'in_progress', 'resolved', 'closed']);

async function loadEvents(ticketIds: string[]) {
  const eventsByTicket: Record<string, any[]> = {};

  await Promise.all(
    ticketIds.map(async (ticketId) => {
      const snapshot = await adminDb
        .collection('support_ticket_events')
        .where('ticketId', '==', ticketId)
        .get();
      eventsByTicket[ticketId] = snapshot.docs
        .map(serializeSupportEvent)
        .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    })
  );

  return eventsByTicket;
}

export async function GET(request: NextRequest) {
  try {
    const adminUser = await requireSupportAdmin(request);

    const status = clean(request.nextUrl.searchParams.get('status'));
    let query: FirebaseFirestore.Query = adminDb.collection('support_tickets');

    if (adminUser.scopeCompanyId) {
      query = query.where('companyId', '==', adminUser.scopeCompanyId);
    }

    if (status && ALLOWED_STATUS.has(status)) {
      query = query.where('status', '==', status);
    }

    const snapshot = await query.limit(100).get();
    const tickets = snapshot.docs
      .map(serializeSupportTicket)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const eventsByTicket = await loadEvents(tickets.map((ticket) => ticket.id));

    return NextResponse.json({
      tickets: tickets.map((ticket) => ({
        ...ticket,
        events: eventsByTicket[ticket.id] || [],
      })),
      kpis: supportKpis(tickets as any[]),
      avisoFeriados:
        Number(hoyEcuador().slice(0, 4)) >= HOLIDAYS_LOADED_UNTIL && hoyEcuador().slice(5) >= '11-01'
          ? `Carga los feriados de ${HOLIDAYS_LOADED_UNTIL + 1} en src/lib/support-hours.ts: los plazos de ese año todavía no los descuentan.`
          : null,
      canales: SUPPORT_CHANNELS,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar soporte.') },
      { status: error.status || 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminUser = await requireSupportAdmin(request);
    const body = await request.json();
    const ticketId = clean(body.ticketId);
    const action = clean(body.action);

    if (action === 'MANUAL_CASE') return registerManualCase(body, adminUser);

    if (action !== 'AI_TRIAGE') {
      return NextResponse.json({ error: 'Accion administrativa no soportada.' }, { status: 400 });
    }

    if (!ticketId) {
      return NextResponse.json({ error: 'Ticket obligatorio.' }, { status: 400 });
    }

    const ticketRef = adminDb.collection('support_tickets').doc(ticketId);
    const ticketSnap = await ticketRef.get();

    if (!ticketSnap.exists) {
      return NextResponse.json({ error: 'Ticket no encontrado.' }, { status: 404 });
    }

    const ticket = ticketSnap.data() || {};
    if (adminUser.scopeCompanyId && ticket.companyId !== adminUser.scopeCompanyId) {
      return NextResponse.json({ error: 'No puedes gestionar tickets de otra empresa.' }, { status: 403 });
    }

    const eventsSnap = await adminDb
      .collection('support_ticket_events')
      .where('ticketId', '==', ticketId)
      .get();
    const events = eventsSnap.docs
      .map(serializeSupportEvent)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))) as Array<{
      message?: string;
      createdAt?: string | null;
    }>;

    const createdAtRaw = ticket.createdAt;
    const createdAtIso =
      createdAtRaw && typeof createdAtRaw.toDate === 'function'
        ? createdAtRaw.toDate().toISOString()
        : typeof createdAtRaw === 'string'
          ? createdAtRaw
          : null;
    const elapsedMinutes = createdAtIso ? minutesBetween(new Date(createdAtIso)) : 0;

    const analysis = await analyzeSupportTicket({
      ticketId,
      moduleLabel: clean(ticket.moduleLabel),
      description: clean(ticket.description),
      priority: clean(ticket.priorityLabel || ticket.priority || 'Normal'),
      status: clean(ticket.status || 'open'),
      companyName: clean(ticket.companyName),
      reporterRoleContext: clean(ticket.reporterEmail || ticket.reporterFullName),
      elapsedMinutes,
      responseSlaMinutes: Number(ticket.responseSlaMinutes || 480),
      resolutionSlaMinutes: Number(ticket.resolutionSlaMinutes || 4320),
      previousEvents: events.map((event) => clean(event.message)).filter(Boolean).slice(-8),
    });

    const now = admin.firestore.FieldValue.serverTimestamp();
    const update: Record<string, unknown> = {
      aiSupportDraft: analysis,
      aiSupportDraftAt: now,
      aiSupportDraftBy: adminUser.uid,
      supportOwnerUid: adminUser.uid,
      supportOwnerEmail: adminUser.email,
      updatedAt: now,
    };

    // El borrador con IA no es una respuesta al cliente: no cambia el estado ni detiene el plazo.
    await ticketRef.update(update);

    await createSupportEvent({
      ticketId,
      companyId: ticket.companyId || null,
      action: 'ai_triage',
      visibility: 'internal',
      actorUid: adminUser.uid,
      actorEmail: adminUser.email,
      actorName: adminUser.displayName || adminUser.email,
      message: `Agente IA genero diagnostico ${analysis.supportLevel}: ${analysis.category}.`,
      status: update.status || ticket.status || 'in_progress',
      aiSupportDraft: analysis,
    });

    if (ticket.companyId) {
      await adminDb.collection('companies').doc(String(ticket.companyId)).collection('auditoria').add({
        companyId: ticket.companyId,
        type: 'support_ai',
        action: 'ai_triage',
        title: 'Agente IA atendio ticket',
        description: `El agente IA genero diagnostico ${analysis.supportLevel} para el ticket ${ticketId}.`,
        createdBy: adminUser.uid,
        createdByEmail: adminUser.email,
        createdAt: now,
      });
    }

    return NextResponse.json({ analysis });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo ejecutar el agente IA.') },
      { status: error.status || 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const adminUser = await requireSupportAdmin(request);
    const body = await request.json();
    const ticketId = clean(body.ticketId);
    const status = clean(body.status) as SupportStatus;
    const solution = clean(body.solution).slice(0, 4000);
    const internalNotes = clean(body.internalNotes).slice(0, 4000);
    const publicMessage = clean(body.publicMessage).slice(0, 4000);
    const priorityRaw = clean(body.priority);

    if (!ticketId) return NextResponse.json({ error: 'Ticket obligatorio.' }, { status: 400 });
    if (!ALLOWED_STATUS.has(status)) return NextResponse.json({ error: 'Estado de soporte inválido.' }, { status: 400 });
    if (priorityRaw && !(priorityRaw in SUPPORT_PRIORITIES)) return NextResponse.json({ error: 'Prioridad inválida.' }, { status: 400 });
    if (['resolved', 'closed'].includes(status) && solution.length < 8) {
      return NextResponse.json({ error: 'Documenta la solución antes de cerrar el ticket.' }, { status: 400 });
    }

    const ticketRef = adminDb.collection('support_tickets').doc(ticketId);
    const ticketSnap = await ticketRef.get();
    if (!ticketSnap.exists) return NextResponse.json({ error: 'Ticket no encontrado.' }, { status: 404 });

    const ticket = ticketSnap.data() || {};
    if (adminUser.scopeCompanyId && ticket.companyId !== adminUser.scopeCompanyId) {
      return NextResponse.json({ error: 'No puedes gestionar tickets de otra empresa.' }, { status: 403 });
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    const update: Record<string, unknown> = {
      status,
      solution,
      internalNotes,
      supportOwnerUid: adminUser.uid,
      supportOwnerEmail: adminUser.email,
      updatedAt: now,
    };

    // Prioridad confirmada o cambiada: el plazo se recalcula desde la hora en que llegó el caso.
    const priority = priorityRaw ? normalizeSupportPriority(priorityRaw) : null;
    const cambiaPrioridad = priority && priority !== ticket.priority;
    if (priority) {
      const sla = getSupportSla(priority);
      const arrived = toDate(ticket.arrivedAt) ?? toDate(ticket.createdAt) ?? new Date();
      Object.assign(update, {
        priority,
        priorityLabel: sla.label,
        priorityConfirmed: true,
        responseSlaMinutes: sla.responseMinutes,
        resolutionSlaMinutes: sla.resolutionMinutes,
        ...slaDueDates(arrived, sla),
        ...(cambiaPrioridad ? { dueSoonNotifiedAt: null } : {}),
      });
    }

    // Solo una respuesta escrita al cliente cuenta como primera respuesta.
    if (publicMessage) {
      update.lastReplyBy = 'support';
      if (!ticket.responseStartedAt) update.responseStartedAt = now;
      if (status === 'open') update.status = 'in_progress';
    }
    if (['resolved', 'closed'].includes(status) && !ticket.resolvedAt) update.resolvedAt = now;

    await ticketRef.update(update);

    const actor = { actorUid: adminUser.uid, actorEmail: adminUser.email, actorName: adminUser.displayName || 'Soporte' };
    if (cambiaPrioridad) {
      await createSupportEvent({
        ticketId,
        companyId: ticket.companyId || null,
        action: 'priority_changed',
        ...actor,
        message: `Soporte ajustó la prioridad a ${getSupportSla(priority!).label}.`,
        priority,
      });
    }
    if (publicMessage) {
      const eventRef = adminDb.collection('support_ticket_events').doc();
      await eventRef.set({
        ticketId,
        companyId: ticket.companyId || null,
        action: 'support_reply',
        ...actor,
        message: publicMessage,
        status: update.status,
        createdAt: now,
      });
      await notifyClientReply({
        id: ticketId,
        number: clean(ticket.number) || ticketId,
        to: clean(ticket.reporterEmail),
        nombre: clean(ticket.reporterFirstName),
        mensaje: publicMessage,
        eventKey: eventRef.id,
      });
    } else if (status !== ticket.status) {
      await createSupportEvent({
        ticketId,
        companyId: ticket.companyId || null,
        action: 'status_updated',
        ...actor,
        message: `Ticket actualizado a ${getSupportStatusLabel(status)}.`,
        status,
        solution: ['resolved', 'closed'].includes(status) ? solution : '',
      });
    }

    if (ticket.companyId) {
      await adminDb.collection('companies').doc(String(ticket.companyId)).collection('auditoria').add({
        companyId: ticket.companyId,
        type: 'support',
        action: 'update_ticket',
        title: 'Ticket de soporte actualizado',
        description: `Ticket ${clean(ticket.number) || ticketId} actualizado a ${getSupportStatusLabel(String(update.status))}.`,
        createdBy: adminUser.uid,
        createdByEmail: adminUser.email,
        createdAt: now,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar el ticket.') },
      { status: error.status || 500 }
    );
  }
}

function toDate(value: any): Date | null {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Indicadores de la bandeja: sin respuesta, por vencer, % en plazo y mediana (horas hábiles), 30 días. */
function supportKpis(tickets: Array<Record<string, any>>, now = new Date()) {
  const desde = now.getTime() - 30 * 86_400_000;
  const sinRespuesta = tickets.filter((t) => !t.responseStartedAt && !['resolved', 'closed'].includes(String(t.status)));
  const porVencer = sinRespuesta.filter((t) => {
    const due = toDate(t.slaResponseDueAt);
    return due && businessMinutesBetween(now, due) <= 60;
  });
  const respondidos = tickets.filter((t) => t.responseStartedAt && (toDate(t.arrivedAt) ?? toDate(t.createdAt))!.getTime() >= desde);
  const enPlazo = respondidos.filter((t) => toDate(t.responseStartedAt)!.getTime() <= (toDate(t.slaResponseDueAt)?.getTime() ?? Infinity));
  const tiempos = respondidos
    .map((t) => businessMinutesBetween(toDate(t.arrivedAt) ?? toDate(t.createdAt)!, toDate(t.responseStartedAt)!))
    .sort((a, b) => a - b);
  const mediana = tiempos.length ? tiempos[Math.floor((tiempos.length - 1) / 2)] : null;
  return {
    sinRespuesta: sinRespuesta.length,
    porVencer: porVencer.length,
    respondidos30: respondidos.length,
    enPlazoPct: respondidos.length ? Math.round((enPlazo.length / respondidos.length) * 100) : null,
    medianaPrimeraRespuesta: mediana,
  };
}

/** Caso que llegó por WhatsApp, correo o llamada: el plazo corre desde la hora real de llegada. */
async function registerManualCase(body: Record<string, any>, adminUser: Awaited<ReturnType<typeof requireSupportAdmin>>) {
  if (!adminUser.isGlobalSupportAdmin) return NextResponse.json({ error: 'Solo soporte de la plataforma registra casos.' }, { status: 403 });
  const companyId = clean(body.companyId);
  const channel = clean(body.channel);
  const subject = clean(body.subject).slice(0, 140);
  const description = clean(body.description).slice(0, 4000);
  const priority = normalizeSupportPriority(body.priority);
  const arrivedAt = toDate(clean(body.arrivedAt));
  if (!companyId) return NextResponse.json({ error: 'Elige la empresa.' }, { status: 400 });
  if (!['whatsapp', 'email', 'phone'].includes(channel)) return NextResponse.json({ error: 'Canal inválido.' }, { status: 400 });
  if (subject.length < 4 || description.length < 4) return NextResponse.json({ error: 'Escribe el asunto y el detalle del caso.' }, { status: 400 });
  if (!arrivedAt || arrivedAt.getTime() > Date.now() + 60_000 || arrivedAt.getTime() < Date.now() - 30 * 86_400_000) {
    return NextResponse.json({ error: 'La hora de llegada no puede ser futura ni de hace más de 30 días.' }, { status: 400 });
  }
  const companySnap = await adminDb.collection('companies').doc(companyId).get();
  if (!companySnap.exists) return NextResponse.json({ error: 'Empresa no encontrada.' }, { status: 404 });
  const company = companySnap.data() || {};
  const ownerId = clean(company.ownerId);
  const owner = ownerId ? (await adminDb.collection('users').doc(ownerId).get()).data() ?? {} : {};
  const reporterEmail = clean(body.reporterEmail) || clean(owner.email);
  const sla = getSupportSla(priority);
  const number = await nextTicketNumber();
  const ref = adminDb.collection('support_tickets').doc();
  const now = admin.firestore.FieldValue.serverTimestamp();
  const moduleKey = clean(body.moduleKey) || 'otro';
  await ref.set({
    number,
    companyId,
    companyName: clean(company.name),
    companyRuc: clean(company.ruc),
    channel,
    moduleKey,
    moduleLabel: getSupportModuleLabel(moduleKey),
    subject,
    description,
    attachments: [],
    reporterFirstName: clean(body.reporterName).split(' ')[0] || '',
    reporterLastName: clean(body.reporterName).split(' ').slice(1).join(' '),
    reporterFullName: clean(body.reporterName),
    reporterEmail,
    reporterUid: null,
    status: 'open',
    priority,
    proposedPriority: priority,
    priorityConfirmed: true,
    priorityLabel: sla.label,
    responseSlaMinutes: sla.responseMinutes,
    resolutionSlaMinutes: sla.resolutionMinutes,
    arrivedAt: admin.firestore.Timestamp.fromDate(arrivedAt),
    ...slaDueDates(arrivedAt, sla),
    registeredBy: adminUser.uid,
    supportOwnerUid: adminUser.uid,
    supportOwnerEmail: adminUser.email,
    responseStartedAt: null,
    lastReplyBy: 'client',
    resolvedAt: null,
    solution: '',
    internalNotes: '',
    createdAt: now,
    updatedAt: now,
  });
  await createSupportEvent({
    ticketId: ref.id,
    companyId,
    action: 'created',
    actorUid: adminUser.uid,
    actorEmail: adminUser.email,
    actorName: `Registrado por soporte (${SUPPORT_CHANNELS[channel as keyof typeof SUPPORT_CHANNELS]})`,
    message: description,
    status: 'open',
    priority,
  });
  await notifySupportNewTicket({
    id: ref.id,
    number,
    priority,
    companyName: clean(company.name) || companyId,
    moduleLabel: getSupportModuleLabel(moduleKey),
    subject,
    description,
    reporterEmail,
    channel: SUPPORT_CHANNELS[channel as keyof typeof SUPPORT_CHANNELS],
    responseDue: addBusinessMinutes(arrivedAt, sla.responseMinutes),
  });
  return NextResponse.json({ ticketId: ref.id, number });
}
