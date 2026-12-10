/** Centros de costo por API: catálogo, asiento manual con centro, obligatoriedad, reporte y aislamiento. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let amb: string;
let rio: string;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

const asiento = (user: Tenant['owner'], centroArriendo?: string) =>
  call('accounting/post-entry', 'POST', {
    user,
    body: {
      companyId: A.companyId,
      date: '2031-03-15',
      description: 'Arriendo sucursal',
      reference: { module: 'manual', operationId: `cc-${Math.random()}` },
      lines: [
        { accountId: '5300', accountCode: '5300', accountName: 'Arriendo del local', debe: 800, haber: 0, centroCostoId: centroArriendo },
        { accountId: '1100', accountCode: '1100', accountName: 'Bancos', debe: 0, haber: 800, centroCostoId: centroArriendo },
      ],
    },
  });

test('crea centros y no repite códigos', async () => {
  const a = await call('centros-costo', 'POST', { user: A.owner, body: { companyId: A.companyId, code: 'amb', name: 'Matriz Ambato' } });
  assert.equal(a.status, 200, a.text);
  amb = a.json.id;
  rio = (await call('centros-costo', 'POST', { user: A.contador, body: { companyId: A.companyId, code: 'RIO', name: 'Sucursal Riobamba' } })).json.id;
  const dup = await call('centros-costo', 'POST', { user: A.owner, body: { companyId: A.companyId, code: 'AMB', name: 'Otra' } });
  assert.equal(dup.status, 409);
});

test('el asiento manual guarda el centro solo en la línea de gasto', async () => {
  const r = await asiento(A.owner, rio);
  assert.equal(r.status, 200, r.text);
  const lineas = await adminDb.collection('companies').doc(A.companyId).collection('journal_lines').where('entryId', '==', r.json.entryId).get();
  const porCuenta = Object.fromEntries(lineas.docs.map((d) => [d.data().accountId, d.data().centroCostoId ?? null]));
  assert.deepEqual(porCuenta, { '5300': rio, '1100': null });
});

test('un centro de otra empresa o inactivo no se acepta', async () => {
  const deB = (await call('centros-costo', 'POST', { user: B.owner, body: { companyId: B.companyId, code: 'XB', name: 'De B' } })).json.id;
  const ajeno = await asiento(A.owner, deB);
  assert.equal(ajeno.status, 400);
  await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, id: amb, active: false } });
  const inactivo = await asiento(A.owner, amb);
  assert.equal(inactivo.status, 400);
  assert.match(inactivo.json.error, /inactivo/);
  await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, id: amb, active: true } });
});

test('obligatorio: sin centro en un gasto no se registra', async () => {
  await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, required: true } });
  const sin = await asiento(A.owner);
  assert.equal(sin.status, 400);
  assert.match(sin.json.error, /centro de costo/);
  assert.equal((await asiento(A.owner, amb)).status, 200);
  await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, required: false } });
});

test('reporte por centro y el centro usado no se borra', async () => {
  const r = await call('reports/centros-costo', 'GET', { user: A.owner, query: { companyId: A.companyId, from: '2031-01-01', to: '2031-12-31' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.totals[rio].expenses, 800);
  assert.equal(r.json.totals[amb].expenses, 800);
  assert.equal(r.json.totals.total.expenses, 1600);
  const borrar = await call('centros-costo', 'DELETE', { user: A.owner, body: { companyId: A.companyId, id: rio } });
  assert.equal(borrar.status, 409);
  const libre = (await call('centros-costo', 'POST', { user: A.owner, body: { companyId: A.companyId, code: 'TMP', name: 'Temporal' } })).json.id;
  assert.equal((await call('centros-costo', 'DELETE', { user: A.owner, body: { companyId: A.companyId, id: libre } })).status, 200);
});

test('otra empresa no ve ni toca los centros ni el reporte de A', async () => {
  assert.equal((await call('centros-costo', 'GET', { user: B.owner, query: { companyId: A.companyId } })).status, 403);
  assert.equal((await call('centros-costo', 'PATCH', { user: B.owner, body: { companyId: A.companyId, required: true } })).status, 403);
  assert.equal((await call('reports/centros-costo', 'GET', { user: B.owner, query: { companyId: A.companyId, from: '2031-01-01', to: '2031-12-31' } })).status, 403);
});
