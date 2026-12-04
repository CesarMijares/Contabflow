/** Avisos de vencimiento de la firma electrónica: 30, 15, 7, 1 días antes y el día que vence. */
process.env.MFA_ENFORCE = 'false';
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { checkCertificateExpiries, daysUntil, runDailyCertificateCheck, thresholdFor } from '@/lib/certificate-expiry';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

const firma = (t: Tenant) => adminDb.collection('companies').doc(t.companyId).collection('config').doc('perfil_firma');
const avisos = async (t: Tenant) =>
  (await adminDb.collection('companies').doc(t.companyId).collection('notifications').get()).docs
    .map((d) => d.data())
    .filter((n) => n.kind === 'firma-vencimiento');
// 10:00 en Ecuador del día indicado.
const dia = (fecha: string) => new Date(`${fecha}T15:00:00Z`);

beforeEach(async () => {
  for (const t of [A, B]) {
    await firma(t).set({ fecha_vigencia: '2027-01-31', aviso_vencimiento: null }, { merge: true });
    const n = await adminDb.collection('companies').doc(t.companyId).collection('notifications').get();
    for (const d of n.docs) await d.ref.delete();
  }
  await adminDb.collection('system').doc('cron_state').delete();
});

test('cálculo de días y umbrales (calendario de Ecuador)', () => {
  assert.equal(daysUntil('2027-01-31', dia('2027-01-01')), 30);
  // 23:30 del 30 en Ecuador ya es 31 en UTC: sigue contando como día 30.
  assert.equal(daysUntil('2027-01-31', new Date('2027-01-31T04:30:00Z')), 1);
  assert.equal(thresholdFor(45), null);
  assert.equal(thresholdFor(30), 30);
  assert.equal(thresholdFor(20), 30);
  assert.equal(thresholdFor(15), 15);
  assert.equal(thresholdFor(3), 7);
  assert.equal(thresholdFor(1), 1);
  assert.equal(thresholdFor(0), 0);
  assert.equal(thresholdFor(-2), -1);
});

test('a 45 días no avisa; a 30 avisa una sola vez; a 15 vuelve a avisar', async () => {
  await checkCertificateExpiries({ now: dia('2026-12-17') });
  assert.equal((await avisos(A)).length, 0);

  await checkCertificateExpiries({ now: dia('2027-01-01') });
  await checkCertificateExpiries({ now: dia('2027-01-02') });
  const tras30 = await avisos(A);
  assert.equal(tras30.length, 1);
  assert.match(tras30[0].title, /30 días/);
  assert.equal(tras30[0].href, '/configuracion-fiscal');

  await checkCertificateExpiries({ now: dia('2027-01-16') });
  assert.equal((await avisos(A)).length, 2);
});

test('el día que vence y ya vencida: avisos críticos, cada uno una vez', async () => {
  await checkCertificateExpiries({ now: dia('2027-01-31') });
  await checkCertificateExpiries({ now: dia('2027-02-02') });
  await checkCertificateExpiries({ now: dia('2027-02-05') });
  const lista = await avisos(A);
  assert.equal(lista.length, 2);
  assert.ok(lista.every((n) => n.severity === 'critical'));
  assert.ok(lista.some((n) => /vence hoy/.test(n.title)));
  assert.ok(lista.some((n) => /venció/.test(n.title)));
});

test('un certificado nuevo reinicia los avisos', async () => {
  await checkCertificateExpiries({ now: dia('2027-01-25') });
  assert.equal((await avisos(A)).length, 1);
  await firma(A).set({ fecha_vigencia: '2027-02-10' }, { merge: true });
  await checkCertificateExpiries({ now: dia('2027-01-25') });
  assert.equal((await avisos(A)).length, 2);
});

test('cada empresa recibe solo su propio aviso', async () => {
  await firma(B).set({ fecha_vigencia: '2028-06-30' }, { merge: true });
  await checkCertificateExpiries({ now: dia('2027-01-25') });
  assert.equal((await avisos(A)).length, 1);
  assert.equal((await avisos(B)).length, 0);
});

test('la revisión diaria corre una vez por día aunque el cron se llame cada 15 minutos', async () => {
  const primera = await runDailyCertificateCheck({ now: dia('2027-01-25') });
  const segunda = await runDailyCertificateCheck({ now: new Date(dia('2027-01-25').getTime() + 15 * 60_000) });
  const otroDia = await runDailyCertificateCheck({ now: dia('2027-01-26') });
  assert.ok(primera);
  assert.equal(segunda, null);
  assert.ok(otroDia);
});

test('la ruta programada responde con el resumen de firmas', async () => {
  process.env.CRON_SECRET = 'b'.repeat(40);
  const r = await call('cron/sri-reintentos', 'GET', { headers: { authorization: `Bearer ${'b'.repeat(40)}` } });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.firmas);
  delete process.env.CRON_SECRET;
});
