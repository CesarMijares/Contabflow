import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyRole } from '@/lib/api-access';
import { createSupportEvent, serializeSupportEvent, serializeSupportTicket } from '@/lib/support-admin';
import { addMinutes, getSupportModuleLabel, getSupportSla, normalizeSupportPriority, SUPPORT_MODULES } from '@/lib/support';

const clean = (value: unknown) => String(value ?? '').trim();

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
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
    const { uid } = await requireUser(request);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar tickets de soporte.'
    );

    const snapshot = await adminDb
      .collection('support_tickets')
      .where('companyId', '==', companyId)
      .limit(50)
      .get();

    const tickets = snapshot.docs
      .map(serializeSupportTicket)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const eventsByTicket = await loadEvents(tickets.map((ticket) => ticket.id));

    return NextResponse.json({
      tickets: tickets.map((ticket) => ({
        ...ticket,
        events: eventsByTicket[ticket.id] || [],
      })),
      modules: SUPPORT_MODULES,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar los tickets.') },
      { status: error.status || 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { uid, email, displayName, profile } = await requireUser(request);
    await enforceRateLimit('support', uid);
    const body = await request.json();
    const companyId = clean(body.companyId || profile.activeCompanyId);
    const firstName = clean(body.firstName);
    const lastName = clean(body.lastName);
    const moduleKey = clean(body.moduleKey);
    const description = clean(body.description);
    const priority = normalizeSupportPriority(body.priority);

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite crear tickets de soporte.'
    );

    if (!firstName || !lastName) {
      return NextResponse.json({ error: 'Nombre y apellido son obligatorios.' }, { status: 400 });
    }

    if (!moduleKey) {
      return NextResponse.json({ error: 'Selecciona el formulario o modulo afectado.' }, { status: 400 });
    }

    if (description.length < 12) {
      return NextResponse.json({ error: 'Describe el problema con mas detalle.' }, { status: 400 });
    }

    const companySnap = await adminDb.collection('companies').doc(companyId).get();
    if (!companySnap.exists) {
      return NextResponse.json({ error: 'Empresa no encontrada.' }, { status: 404 });
    }

    const company = companySnap.data() || {};
    const ticketRef = adminDb.collection('support_tickets').doc();
    const now = admin.firestore.FieldValue.serverTimestamp();
    const createdAt = new Date();
    const sla = getSupportSla(priority);
    const reporterFullName = `${firstName} ${lastName}`.trim();

    await ticketRef.set({
      companyId,
      companyName: clean(company.name),
      moduleKey,
      moduleLabel: getSupportModuleLabel(moduleKey),
      description,
      reporterFirstName: firstName,
      reporterLastName: lastName,
      reporterFullName,
      reporterEmail: email,
      reporterUid: uid,
      reporterDisplayName: displayName,
      status: 'open',
      priority,
      priorityLabel: sla.label,
      responseSlaMinutes: sla.responseMinutes,
      resolutionSlaMinutes: sla.resolutionMinutes,
      slaResponseDueAt: admin.firestore.Timestamp.fromDate(addMinutes(createdAt, sla.responseMinutes)),
      slaResolutionDueAt: admin.firestore.Timestamp.fromDate(addMinutes(createdAt, sla.resolutionMinutes)),
      supportOwnerUid: null,
      supportOwnerEmail: null,
      responseStartedAt: null,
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
      message: `Ticket creado para ${getSupportModuleLabel(moduleKey)} con prioridad ${sla.label}.`,
      status: 'open',
      priority,
    });

    await adminDb.collection('companies').doc(companyId).collection('auditoria').add({
      companyId,
      type: 'support',
      action: 'create_ticket',
      title: 'Ticket de soporte creado',
      description: `Se creo el ticket ${ticketRef.id} para ${getSupportModuleLabel(moduleKey)}.`,
      createdBy: uid,
      createdByEmail: email,
      createdAt: now,
    });

    return NextResponse.json({ ticketId: ticketRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear el ticket.') },
      { status: error.status || 500 }
    );
  }
}
