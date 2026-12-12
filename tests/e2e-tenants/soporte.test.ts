/**
 * Canal de soporte (ítem 55) por las rutas reales: ticket con número y prioridad propuesta, aviso a
 * soporte, conversación, notas internas ocultas, respuesta de soporte por correo, cambio de prioridad,
 * caso manual con la hora real, recordatorio «por vencer» y aislamiento entre empresas.
 */
process.env.MFA_ENFORCE = 'false';
process.env.EMAIL_FROM = 'ContabFlow <no-responder@iatalenthub.com>';
process.env.EMAIL_ALLOWLIST = '*@*';
process.env.SUPPORT_NOTIFY_EMAIL = 'bandeja@iatalenthub.com';
process.env.ADMIN_PANEL_EMAILS = 'jefe@contabflow.test';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { setEmailTransportForTests } from '@/lib/email';
import { remindDueSoonTickets } from '@/lib/support-admin';
import { call, createUser, type TestUser } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let jefe: TestUser;
const correos: { to: string; subject: string; text: string }[] = [];
let ticketId = '';

const nuevo = (user: TestUser, companyId: string, extra: Record<string, unknown> = {}) =>
  call('support/tickets', 'POST', {
    user,
    body: {
      companyId,
      firstName: 'Luis',
      lastName: 'Pérez',
      moduleKey: 'facturacion',
      subject: 'Factura en proceso',
      description: 'La factura 001-002-123 quedó En proceso desde ayer.',
      impact: { bloqueo: 'alternativa', plazo: true, todos: false },
      ...extra,
    },
  });

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  jefe = await createUser('jefe-soporte', 'jefe@contabflow.test', { emailVerified: true });
  setEmailTransportForTests(async (m) => {
    correos.push({ to: m.to, subject: m.subject, text: m.text ?? '' });
    return { id: `x${correos.length}` };
  });
});

after(() => setEmailTransportForTests(null));

test('crear ticket: número, prioridad propuesta, plazo hábil y aviso a la bandeja', async () => {
  assert.equal((await nuevo(A.contador, A.companyId, { impact: { bloqueo: 'x' } })).status, 400, 'sin las tres respuestas');
  const r = await nuevo(A.contador, A.companyId, {
    attachments: [
      { pathname: `company-assets/${A.companyId}/soporte/1-captura.png`, name: 'captura.png' },
      { pathname: `company-assets/${B.companyId}/soporte/ajeno.png`, name: 'ajeno.png' },
    ],
  });
  assert.equal(r.status, 200, r.text);
  ticketId = r.json.ticketId;
  assert.match(r.json.number, /^SOP-\d{4}$/);
  assert.equal(r.json.priority, 'high');
  assert.ok(r.json.aviso);
  const t = (await adminDb.collection('support_tickets').doc(ticketId).get()).data()!;
  assert.equal(t.priorityConfirmed, false);
  assert.deepEqual(t.attachments.map((a: any) => a.name), ['captura.png'], 'el adjunto de otra empresa se descarta');
  assert.ok(t.slaResponseDueAt.toMillis() > Date.now());
  const aviso = correos.find((c) => c.to === 'bandeja@iatalenthub.com');
  assert.ok(aviso, 'aviso a la bandeja');
  assert.match(aviso!.subject, new RegExp(`^\\[${r.json.number}\\] Alta`));
});

test('el cliente no ve notas internas ni borradores; otra empresa no lo ve ni responde', async () => {
  await adminDb.collection('support_tickets').doc(ticketId).update({ internalNotes: 'secreto interno', aiSupportDraft: { probableCause: 'x' } });
  await adminDb.collection('support_ticket_events').add({ ticketId, companyId: A.companyId, action: 'ai_triage', visibility: 'internal', message: 'diagnóstico IA', createdAt: Timestamp.now() });
  const r = await call('support/tickets', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  assert.ok(!r.text.includes('secreto interno'));
  assert.ok(!r.text.includes('diagnóstico IA'));
  assert.ok(!('aiSupportDraft' in r.json.tickets[0]));

  assert.equal((await call('support/tickets', 'GET', { user: B.owner, query: { companyId: A.companyId } })).status, 403);
  const ajeno = await call('support/tickets', 'PATCH', { user: B.owner, body: { ticketId, action: 'reply', message: 'hola' } });
  assert.equal(ajeno.status, 403, ajeno.text);
});

test('la bandeja es solo de soporte de la plataforma (el dueño ya no entra)', async () => {
  assert.equal((await call('admin/support', 'GET', { user: A.owner })).status, 403);
  const r = await call('admin/support', 'GET', { user: jefe });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.kpis.sinRespuesta >= 1, true);
});

test('soporte confirma otra prioridad: el plazo se recalcula desde que llegó', async () => {
  const antes = (await adminDb.collection('support_tickets').doc(ticketId).get()).data()!;
  const r = await call('admin/support', 'PUT', { user: jefe, body: { ticketId, status: 'open', priority: 'normal', solution: '', internalNotes: 'nota' } });
  assert.equal(r.status, 200, r.text);
  const t = (await adminDb.collection('support_tickets').doc(ticketId).get()).data()!;
  assert.equal(t.priority, 'normal');
  assert.equal(t.priorityConfirmed, true);
  assert.ok(t.slaResponseDueAt.toMillis() > antes.slaResponseDueAt.toMillis(), 'Normal da más plazo que Alta');
  assert.equal(t.responseStartedAt, null, 'cambiar la prioridad no es una respuesta');
});

test('soporte responde: cuenta como primera respuesta y le llega al cliente por correo', async () => {
  const previos = correos.length;
  const r = await call('admin/support', 'PUT', { user: jefe, body: { ticketId, status: 'in_progress', priority: 'normal', publicMessage: 'Ya la reintentamos y está autorizada.', solution: '', internalNotes: 'nota' } });
  assert.equal(r.status, 200, r.text);
  const t = (await adminDb.collection('support_tickets').doc(ticketId).get()).data()!;
  assert.ok(t.responseStartedAt);
  assert.equal(t.lastReplyBy, 'support');
  const correo = correos.slice(previos).find((c) => c.to === A.contador.email);
  assert.ok(correo, 'correo al cliente');
  assert.match(correo!.subject, /Te respondimos$/);
  const vista = await call('support/tickets', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  const eventos = vista.json.tickets.find((x: any) => x.id === ticketId).events.map((e: any) => e.action);
  assert.ok(eventos.includes('support_reply'));
  assert.ok(eventos.includes('priority_changed'));
});

test('el cliente responde y marca resuelto; si vuelve a escribir, se reabre', async () => {
  assert.equal((await call('support/tickets', 'PATCH', { user: A.contador, body: { ticketId, action: 'reply', message: 'Sí, ya la veo.' } })).status, 200);
  assert.equal((await call('support/tickets', 'PATCH', { user: A.contador, body: { ticketId, action: 'resolve' } })).status, 200);
  assert.equal((await adminDb.collection('support_tickets').doc(ticketId).get()).data()!.status, 'resolved');
  const r = await call('support/tickets', 'PATCH', { user: A.contador, body: { ticketId, action: 'reply', message: 'Volvió a pasar con otra factura.' } });
  assert.equal(r.json.reabierto, true);
  assert.equal((await adminDb.collection('support_tickets').doc(ticketId).get()).data()!.status, 'in_progress');
});

test('caso manual por WhatsApp: el plazo corre desde la hora real de llegada', async () => {
  const llegada = new Date(Date.now() - 2 * 3600_000).toISOString();
  assert.equal((await call('admin/support', 'POST', { user: jefe, body: { action: 'MANUAL_CASE', companyId: A.companyId, channel: 'fax', subject: 'x', description: 'y' } })).status, 400);
  const futura = await call('admin/support', 'POST', { user: jefe, body: { action: 'MANUAL_CASE', companyId: A.companyId, channel: 'whatsapp', subject: 'No puedo entrar', description: 'Pide un código', arrivedAt: new Date(Date.now() + 3600_000).toISOString() } });
  assert.equal(futura.status, 400);
  const r = await call('admin/support', 'POST', {
    user: jefe,
    body: { action: 'MANUAL_CASE', companyId: A.companyId, channel: 'whatsapp', subject: 'No puedo entrar', description: 'Pide un código que no llega', priority: 'critical', arrivedAt: llegada },
  });
  assert.equal(r.status, 200, r.text);
  const t = (await adminDb.collection('support_tickets').doc(r.json.ticketId).get()).data()!;
  assert.equal(t.channel, 'whatsapp');
  assert.equal(t.arrivedAt.toDate().toISOString(), llegada);
  assert.equal(t.reporterEmail, A.owner.email, 'sin correo, responde al dueño');
});

test('recordatorio «por vencer»: un aviso por ticket sin respuesta', async () => {
  const r = await nuevo(A.contador, A.companyId, { subject: 'Urgente', impact: { bloqueo: 'bloqueado', plazo: true, todos: true } });
  await adminDb.collection('support_tickets').doc(r.json.ticketId).update({ slaResponseDueAt: Timestamp.fromDate(new Date(Date.now() + 60_000)) });
  const previos = correos.length;
  assert.ok((await remindDueSoonTickets()) >= 1);
  assert.ok(correos.slice(previos).some((c) => c.subject.startsWith(`[${r.json.number}]`)));
  const otra = correos.length;
  await remindDueSoonTickets();
  assert.ok(!correos.slice(otra).some((c) => c.subject.startsWith(`[${r.json.number}]`)), 'no se repite');
});
