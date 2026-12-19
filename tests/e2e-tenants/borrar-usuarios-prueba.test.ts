/** Scripts/borrar-usuarios-prueba.ts: borra solo cuentas de prueba y deja intactas las reales. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { users } from './fake-firebase-admin';
import { esCorreoDePrueba, main } from '../../Scripts/borrar-usuarios-prueba';

test('qué correos cuentan como de prueba', () => {
  assert.equal(esCorreoDePrueba('pruebascontabflow+cf-pro-dueno@iatalenthub.com'), true);
  assert.equal(esCorreoDePrueba('yo+cf-empresarial-contador@gmail.com'), true);
  assert.equal(esCorreoDePrueba('enterprise.demo@contabflow.app'), true);
  assert.equal(esCorreoDePrueba('cesarmijares18@gmail.com'), false);
  assert.equal(esCorreoDePrueba('cliente+facturas@gmail.com'), false);
});

test('borra usuarios y empresas de prueba; conserva cuentas reales y protegidas', async () => {
  users.set('prueba', { uid: 'prueba', email: 'yo+cf-pro-dueno@x.ec' });
  users.set('real', { uid: 'real', email: 'real@x.ec' });
  users.set('admin', { uid: 'admin', email: 'jefe+cf-pro-dueno@x.ec' }); // alias de prueba, pero protegido
  await adminDb.collection('users').doc('prueba').set({ email: 'yo+cf-pro-dueno@x.ec', companyIds: ['cp'] });
  await adminDb.collection('users').doc('prueba').collection('private').doc('mfa').set({ secret: 'enc:v1:x' });
  await adminDb.collection('users').doc('real').set({ email: 'real@x.ec', companyIds: ['cp', 'cr'], activeCompanyId: 'cp' });
  await adminDb.collection('companies').doc('cp').set({ name: 'Prueba Pro', isTestAccount: true, ownerId: 'prueba' });
  await adminDb.collection('companies').doc('cp').collection('users').doc('real').set({ role: 'contador' });
  await adminDb.collection('companies').doc('cp').collection('facturas').doc('f1').set({ total: 1 });
  await adminDb.collection('companies').doc('cr').set({ name: 'Real S.A.', ownerId: 'real' });

  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: 'produccion' });
  process.env.ADMIN_PANEL_EMAILS = 'jefe+cf-pro-dueno@x.ec';
  process.argv.push('--permitir-produccion', '--confirmar');
  const logs: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => logs.push(a.join(' '));
  try {
    await main();
  } finally {
    console.log = log;
  }
  assert.ok(logs.some((l) => l.includes('Usuario borrado: yo+cf-pro-dueno@x.ec')), logs.join('\n'));
  assert.ok(!logs.some((l) => l.includes('borrado') && (l.includes('real@x.ec') || l.includes('jefe+cf'))), 'no borra cuentas reales ni protegidas');
  assert.equal(users.has('prueba'), false);
  assert.equal((await adminDb.collection('users').doc('prueba').get()).exists, false);
  assert.equal((await adminDb.collection('users').doc('prueba').collection('private').doc('mfa').get()).exists, false);
  assert.equal((await adminDb.collection('companies').doc('cp').get()).exists, false);
  assert.equal((await adminDb.collection('companies').doc('cp').collection('facturas').doc('f1').get()).exists, false);
  // Lo real y lo protegido se conservan.
  assert.equal(users.has('real'), true);
  assert.equal(users.has('admin'), true);
  assert.equal((await adminDb.collection('companies').doc('cr').get()).exists, true);
  const real = (await adminDb.collection('users').doc('real').get()).data()!;
  assert.deepEqual(real.companyIds, ['cr']);
  assert.equal(real.activeCompanyId, 'cr');
});
