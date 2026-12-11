/** Borrado de cuentas canceladas por API (ítem 63): solo administrador, plazo, confirmación y alcance. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { blobs } from '@vercel/blob';
import { adminDb } from '@/lib/firebase-admin';
import { users } from 'firebase-admin';
import { call, createUser, type TestUser } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let jefe: TestUser;
const empresa = (t: Tenant) => adminDb.collection('companies').doc(t.companyId);
const haceDias = (n: number) => new Date(Date.now() - n * 86400000).toISOString();

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  process.env.ADMIN_PANEL_EMAILS = 'jefe@contabflow.test';
  jefe = await createUser('jefe', 'jefe@contabflow.test', { emailVerified: true });
  // El contador de A también pertenece a B: debe conservar su acceso.
  await adminDb.collection('users').doc(A.contador.uid).set({ companyIds: [A.companyId, B.companyId], activeCompanyId: A.companyId }, { merge: true });
  blobs.set(`company-assets/${A.companyId}/productos/1-a.png`, { body: 'x', contentType: 'image/png' });
  blobs.set(`billing-proofs/${A.companyId}/1-pago.pdf`, { body: 'x', contentType: 'application/pdf' });
  blobs.set(`company-assets/${B.companyId}/productos/1-b.png`, { body: 'x', contentType: 'image/png' });
  await adminDb.collection('support_tickets').doc('t-a').set({ companyId: A.companyId, asunto: 'Ayuda' });
  await adminDb.collection('support_ticket_events').doc('ev-a').set({ ticketId: 't-a', mensaje: 'hola' });
  await adminDb.collection('billing_transactions').doc('pago-a').set({ companyId: A.companyId, monto: 19.99 });
});

const borrar = (user: TestUser, companyId: string, confirmacion: string) =>
  call('admin/cuentas-canceladas', 'POST', { user, body: { companyId, confirmacion } });
const rucDe = async (t: Tenant) => String((await empresa(t).get()).data()!.ruc || t.companyId);

test('solo un administrador de la plataforma ve la lista o borra', async () => {
  assert.equal((await call('admin/cuentas-canceladas', 'GET', { user: A.owner })).status, 403);
  assert.equal((await borrar(A.owner, A.companyId, await rucDe(A))).status, 403, 'ni el dueño de la empresa');
});

test('una cuenta vencida sin cancelar o dentro del plazo de exportación no se borra', async () => {
  await empresa(A).set({ planExpiresAt: haceDias(60), cancelacion: null }, { merge: true });
  assert.equal((await borrar(jefe, A.companyId, await rucDe(A))).status, 409, 'vencida por falta de pago');
  await empresa(A).set({ planExpiresAt: haceDias(10), cancelacion: { estado: 'solicitada' } }, { merge: true });
  const r = await borrar(jefe, A.companyId, await rucDe(A));
  assert.equal(r.status, 409);
  assert.match(r.json.error, /Todavía puede exportar/);
});

test('lista la cuenta cancelada con su vista previa, sin borrar nada', async () => {
  await empresa(A).set({ planExpiresAt: haceDias(45) }, { merge: true });
  const l = await call('admin/cuentas-canceladas', 'GET', { user: jefe });
  assert.equal(l.status, 200, l.text);
  const fila = l.json.candidates.find((c: any) => c.companyId === A.companyId);
  assert.equal(fila.status.eligible, true);
  assert.ok(!l.json.candidates.some((c: any) => c.companyId === B.companyId));
  const p = await call('admin/cuentas-canceladas', 'GET', { user: jefe, query: { companyId: A.companyId } });
  assert.equal(p.status, 200, p.text);
  assert.ok(p.json.preview.totalDocs > 10);
  assert.equal(p.json.preview.blobs, 2);
  assert.equal(p.json.preview.supportTickets, 1);
  assert.equal(p.json.preview.usersToDelete, 1, 'la dueña');
  assert.equal(p.json.preview.usersToKeep, 1, 'el contador, que está en B');
  assert.ok((await empresa(A).get()).exists);
});

test('exige escribir el RUC para confirmar', async () => {
  const r = await borrar(jefe, A.companyId, 'otra cosa');
  assert.equal(r.status, 400);
  assert.ok((await empresa(A).get()).exists);
});

test('borra la empresa, sus archivos, tickets y accesos; conserva B, los pagos y un registro sin datos personales', async () => {
  const r = await borrar(jefe, A.companyId, await rucDe(A));
  assert.equal(r.status, 200, r.text);
  assert.equal((await empresa(A).get()).exists, false);
  assert.equal((await empresa(A).collection('journal_entries').get()).size, 0, 'sin subcolecciones huérfanas');
  assert.ok(![...blobs.keys()].some((k) => k.includes(`/${A.companyId}/`)), 'archivos de A borrados');
  assert.ok(blobs.has(`company-assets/${B.companyId}/productos/1-b.png`), 'archivos de B intactos');
  assert.equal((await adminDb.collection('support_tickets').doc('t-a').get()).exists, false);
  assert.equal((await adminDb.collection('support_ticket_events').doc('ev-a').get()).exists, false);
  assert.ok((await adminDb.collection('billing_transactions').doc('pago-a').get()).exists, 'el pago de la suscripción se conserva');

  assert.equal(users.has(A.owner.uid), false, 'el acceso de la dueña se borra');
  assert.equal((await adminDb.collection('users').doc(A.owner.uid).get()).exists, false);
  const contador = (await adminDb.collection('users').doc(A.contador.uid).get()).data()!;
  assert.deepEqual(contador.companyIds, [B.companyId]);
  assert.equal(contador.activeCompanyId, B.companyId);
  assert.ok(users.has(A.contador.uid));

  assert.ok((await empresa(B).get()).exists);
  const registro = (await adminDb.collection('account_deletions').doc(A.companyId).get()).data()!;
  assert.equal(registro.deletedBy, jefe.uid);
  assert.equal(registro.usersDeleted, 1);
  assert.ok(!JSON.stringify(registro).includes('@'), 'sin correos');
  assert.equal((await borrar(jefe, A.companyId, 'x')).status, 404, 'no se borra dos veces');
});
