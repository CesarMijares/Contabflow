import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import admin from 'firebase-admin';
import { analyzeSupportTicket } from '@/ai/flows/support-ticket-agent';
import { adminDb } from '@/lib/firebase-admin';
import {
  createSupportEvent,
  requireSupportAdmin,
  serializeSupportEvent,
  serializeSupportTicket,
} from '@/lib/support-admin';
import { getSupportStatusLabel, type SupportStatus } from '@/lib/support';
import { minutesBetween } from '@/lib/support';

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

    if (ticket.status === 'open') {
      update.status = 'in_progress';
    }

    if (!ticket.responseStartedAt) {
      update.responseStartedAt = now;
    }

    await ticketRef.update(update);

    await createSupportEvent({
      ticketId,
      companyId: ticket.companyId || null,
      action: 'ai_triage',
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
    const solution = clean(body.solution);
    const internalNotes = clean(body.internalNotes);
    const publicMessage = clean(body.publicMessage);

    if (!ticketId) {
      return NextResponse.json({ error: 'Ticket obligatorio.' }, { status: 400 });
    }

    if (!ALLOWED_STATUS.has(status)) {
      return NextResponse.json({ error: 'Estado de soporte invalido.' }, { status: 400 });
    }

    if (['resolved', 'closed'].includes(status) && solution.length < 8) {
      return NextResponse.json({ error: 'Documenta la solucion antes de cerrar el ticket.' }, { status: 400 });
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

    const now = admin.firestore.FieldValue.serverTimestamp();
    const update: Record<string, unknown> = {
      status,
      solution,
      internalNotes,
      supportOwnerUid: adminUser.uid,
      supportOwnerEmail: adminUser.email,
      updatedAt: now,
    };

    if (status === 'in_progress' && !ticket.responseStartedAt) {
      update.responseStartedAt = now;
    }

    if (['resolved', 'closed'].includes(status) && !ticket.resolvedAt) {
      update.resolvedAt = now;
    }

    await ticketRef.update(update);

    await createSupportEvent({
      ticketId,
      companyId: ticket.companyId || null,
      action: 'status_updated',
      actorUid: adminUser.uid,
      actorEmail: adminUser.email,
      actorName: adminUser.displayName || adminUser.email,
      message: publicMessage || `Ticket actualizado a ${getSupportStatusLabel(status)}.`,
      status,
      solution: ['resolved', 'closed'].includes(status) ? solution : '',
    });

    if (ticket.companyId) {
      await adminDb.collection('companies').doc(String(ticket.companyId)).collection('auditoria').add({
        companyId: ticket.companyId,
        type: 'support',
        action: 'update_ticket',
        title: 'Ticket de soporte actualizado',
        description: `Ticket ${ticketId} actualizado a ${getSupportStatusLabel(status)}.`,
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
