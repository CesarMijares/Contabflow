/**
 * Sección 7 de la lista de lanzamiento: avisos de vencimiento por correo,
 * cancelación por el dueño y descarga de datos con el plan vencido.
 */
process.env.MFA_ENFORCE = 'false';
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { setEmailTransportForTests, type EmailTransport } from '@/lib/email';
import { buildPlanReminder, runDailyPlanExpiryReminders, sendPlanExpiryReminders } from '@/lib/plan-expiry-reminders';
import { evaluateAccess } from '@/lib/access-control';
import { computePlanWindow } from '@/lib/billing';
import { applyBillingPlanToUserAndCompanies } from '@/lib/billing-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const enviados: Parameters<EmailTransport>[0][] = [];
const DAY = 86_400_000;
/** Mediodía de Ecuador del 8-dic-2026: evita bordes de medianoche. */
const HOY = new Date('2026-12-08T17:00:00Z');
const enDias = (n: number) => Timestamp.fromDate(new Date(HOY.getTime() + n * DAY));
const empresa = (t: Tenant) => adminDb.collection('companies').doc(t.companyId);
const previousEnv = { VERCEL_ENV: process.env.VERCEL_ENV, EMAIL_FROM: process.env.EMAIL_FROM };

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  process.env.VERCEL_ENV = 'production';
  process.env.EMAIL_FROM = 'ContabFlow <facturas@iatalenthub.com>';
  setEmailTransportForTests(async (message) => {
    enviados.push(message);
    return { id: `re_${enviados.length}` };
  });
});

after(() => {
  setEmailTransportForTests(null);
  process.env.VERCEL_ENV = previousEnv.VERCEL_ENV;
  process.env.EMAIL_FROM = previousEnv.EMAIL_FROM;
  if (previousEnv.VERCEL_ENV === undefined) delete process.env.VERCEL_ENV;
  if (previousEnv.EMAIL_FROM === undefined) delete process.env.EMAIL_FROM;
});

beforeEach(async () => {
  enviados.length = 0;
  for (const t of [A, B]) {
    await empresa(t).set({ planExpiresAt: enDias(60), status: 'active', avisoPlan: null, cancelacion: null }, { merge: true });
  }
});

test('los textos piden renovar antes de vencer y ofrecen la descarga después', () => {
  const antes = buildPlanReminder({ dias: 3, fechaVence: '2026-12-11', empresa: 'Alfa', plan: 'Básico', cancelada: false });
  assert.match(antes.subject, /vence en 3 días/);
  assert.match(antes.text, /11\/12\/2026/);
  assert.match(antes.text, /\/pricing/);
  assert.doesNotMatch(antes.text, /mi-suscripcion/);

  const despues = buildPlanReminder({ dias: -3, fechaVence: '2026-12-05', empresa: 'Alfa', plan: 'Básico', cancelada: false });
  assert.match(despues.subject, /venció/);
  assert.match(despues.text, /hasta el 04\/01\/2027/);
  assert.match(despues.text, /mi-suscripcion/);

  const cancelada = buildPlanReminder({ dias: 0, fechaVence: '2026-12-08', empresa: '<Alfa>', plan: 'Básico', cancelada: true });
  assert.match(cancelada.subject, /terminó hoy/);
  assert.doesNotMatch(cancelada.text, /\/pricing/);
  assert.match(cancelada.html, /&lt;Alfa&gt;/);
});

test('avisa al dueño 3 días antes, una sola vez por fecha de vencimiento', async () => {
  await empresa(A).set({ planExpiresAt: enDias(3) }, { merge: true });

  const primero = await sendPlanExpiryReminders({ now: HOY });
  const deA = primero.detalle.filter((d) => d.companyId === A.companyId);
  assert.deepEqual(deA, [{ companyId: A.companyId, dias: 3, estado: 'sent' }]);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].to, A.owner.email);
  assert.match(enviados[0].subject, /vence en 3 días/);

  await sendPlanExpiryReminders({ now: HOY });
  assert.equal(enviados.length, 1, 'no repite el mismo aviso');

  // Dos días después toca el aviso de 1 día.
  await sendPlanExpiryReminders({ now: new Date(HOY.getTime() + 2 * DAY) });
  assert.equal(enviados.length, 2);
  assert.match(enviados[1].subject, /vence mañana/);

  // Renueva: la fecha cambia y los avisos empiezan de nuevo.
  await empresa(A).set({ planExpiresAt: enDias(33) }, { merge: true });
  await sendPlanExpiryReminders({ now: new Date(HOY.getTime() + 30 * DAY) });
  assert.equal(enviados.length, 3);
  assert.match(enviados[2].subject, /vence en 3 días/);
});

test('fuera de los días de aviso o con la empresa suspendida no escribe', async () => {
  await empresa(A).set({ planExpiresAt: enDias(5) }, { merge: true });
  await empresa(B).set({ planExpiresAt: enDias(1), status: 'suspended' }, { merge: true });
  await sendPlanExpiryReminders({ now: HOY });
  assert.equal(enviados.length, 0);
});

test('si el dueño canceló, no le pide renovar y el día que vence le recuerda descargar sus datos', async () => {
  await empresa(A).set({ planExpiresAt: enDias(3), cancelacion: { estado: 'solicitada' } }, { merge: true });
  await sendPlanExpiryReminders({ now: HOY });
  assert.equal(enviados.length, 0);

  await sendPlanExpiryReminders({ now: new Date(HOY.getTime() + 3 * DAY) });
  assert.equal(enviados.length, 1);
  assert.match(enviados[0].subject, /terminó hoy/);
  assert.match(enviados[0].text, /mi-suscripcion/);
});

test('la revisión diaria corre una sola vez por día aunque el cron se llame varias veces', async () => {
  await adminDb.collection('system').doc('cron_state').set({ planRemindersLastRun: null }, { merge: true });
  const dia = new Date('2027-02-01T17:00:00Z');
  assert.notEqual(await runDailyPlanExpiryReminders({ now: dia }), null);
  assert.equal(await runDailyPlanExpiryReminders({ now: dia }), null);
});

test('solo el dueño cancela; el administrador ve el estado; se puede anular', async () => {
  const query = { companyId: A.companyId };
  const contador = await call('billing/cancelacion', 'POST', { user: A.contador, body: { companyId: A.companyId } });
  assert.equal(contador.status, 403);

  const otraEmpresa = await call('billing/cancelacion', 'POST', { user: B.owner, body: { companyId: A.companyId } });
  assert.equal(otraEmpresa.status, 403);

  const cancelada = await call('billing/cancelacion', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, motivo: 'Cierro el negocio' },
  });
  assert.equal(cancelada.status, 200, cancelada.text);
  assert.equal(cancelada.json.cancelada, true);
  assert.equal(cancelada.json.planVencido, false);
  assert.equal((await empresa(A).get()).data()?.cancelacion?.estado, 'solicitada');
  assert.equal((await adminDb.collection('billing_cancellations').doc(A.companyId).get()).data()?.motivo, 'Cierro el negocio');

  const reactivada = await call('billing/cancelacion', 'DELETE', { user: A.owner, query });
  assert.equal(reactivada.status, 200, reactivada.text);
  assert.equal(reactivada.json.cancelada, false);
  assert.equal((await empresa(A).get()).data()?.cancelacion, undefined);
});

test('con el plan vencido, el dueño puede entrar a Mi suscripción y descargar sus datos', async () => {
  await empresa(A).set({ planExpiresAt: enDias(-400) }, { merge: true });

  const access = evaluateAccess('/mi-suscripcion', { role: 'owner', plan: 'basic', planExpiresAt: new Date(Date.now() - DAY) });
  assert.equal(access.allowed, true);
  const otraRuta = evaluateAccess('/facturacion', { role: 'owner', plan: 'basic', planExpiresAt: new Date(Date.now() - DAY) });
  assert.equal(otraRuta.allowed, false);
  const contador = evaluateAccess('/mi-suscripcion', { role: 'accountant', plan: 'basic' });
  assert.equal(contador.allowed, false);

  const estado = await call('billing/cancelacion', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(estado.status, 200, estado.text);
  assert.equal(estado.json.planVencido, true);

  const backup = await call('company/backups', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(backup.status, 200, backup.text);
  assert.ok(backup.json.backup.collections.facturas.length > 0);
  assert.ok(backup.json.backup.collections.clientes.length > 0);
});

test('renovar el mismo plan antes de vencer suma 30 días; cambiar de plan empieza hoy', () => {
  const hoy = new Date('2026-12-08T17:00:00Z');
  const vence = new Date('2026-12-13T17:00:00Z');
  const mismo = computePlanWindow('basic', hoy, { plan: 'basic', planExpiresAt: Timestamp.fromDate(vence) });
  assert.equal(mismo.periodStart.toISOString(), vence.toISOString());
  assert.equal(mismo.expiresAt.toISOString(), '2027-01-12T17:00:00.000Z');

  const cambio = computePlanWindow('pro', hoy, { plan: 'basic', planExpiresAt: Timestamp.fromDate(vence) });
  assert.equal(cambio.periodStart.toISOString(), hoy.toISOString());

  const vencido = computePlanWindow('basic', hoy, { plan: 'basic', planExpiresAt: new Date('2026-12-01T00:00:00Z') });
  assert.equal(vencido.periodStart.toISOString(), hoy.toISOString());
});

test('un pago confirmado suma días a la vigencia y anula la cancelación pendiente', async () => {
  const vence = new Date(Date.now() + 5 * DAY);
  await empresa(A).set({ plan: 'basic', planExpiresAt: Timestamp.fromDate(vence), cancelacion: { estado: 'solicitada' } }, { merge: true });
  const window = await applyBillingPlanToUserAndCompanies({
    userId: A.owner.uid,
    requestedPlan: 'basic',
    subscriptionStatus: 'active',
    billingSource: 'manual',
    targetCompanyId: A.companyId,
  });
  assert.equal(window.periodStart.getTime(), vence.getTime());
  const data = (await empresa(A).get()).data()!;
  assert.equal(data.cancelacion, undefined);
  assert.equal(data.planExpiresAt.toDate().getTime(), window.expiresAt.getTime());
});
