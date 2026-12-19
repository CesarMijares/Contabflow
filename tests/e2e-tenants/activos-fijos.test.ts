/** Activos fijos por API: alta, depreciación del mes sin duplicar, reverso, edición limitada, importación y aislamiento. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let assetId: string;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const chart = adminDb.collection('companies').doc(A.companyId).collection('chart_of_accounts');
  await chart.doc('1510').set({ code: '1510', name: 'Depreciación acumulada muebles y equipos', type: 'ASSET', acceptsEntries: true, isActive: true });
  await chart.doc('5400').set({ code: '5400', name: 'Gasto depreciación', type: 'EXPENSE', acceptsEntries: true, isActive: true });
});

const nuevo = {
  nombre: 'Estanterías bodega',
  categoria: 'muebles',
  fechaUso: '2030-01-01',
  costo: 2400,
  residual: 0,
  vidaUtilMeses: 120,
  depAcumInicial: 0,
  cuentaActivoId: '1500',
  cuentaDepAcumId: '1510',
  cuentaGastoId: '5400',
};

test('registra un activo y rechaza cuentas de tipo equivocado', async () => {
  const malo = await call('activos-fijos', 'POST', { user: A.owner, body: { companyId: A.companyId, ...nuevo, cuentaGastoId: '1100' } });
  assert.equal(malo.status, 400);
  const r = await call('activos-fijos', 'POST', { user: A.contador, body: { companyId: A.companyId, ...nuevo } });
  assert.equal(r.status, 200, r.text);
  assetId = r.json.id;
  const lista = await call('activos-fijos', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(lista.json.assets.find((a: any) => a.id === assetId).valorLibros, 2400);
});

test('depreciación del mes: vista previa, registro, no duplica y queda en los libros', async () => {
  const prev = await call('activos-fijos/depreciacion', 'GET', { user: A.owner, query: { companyId: A.companyId, month: '2030-01' } });
  assert.equal(prev.status, 200, prev.text);
  assert.equal(prev.json.preview.total, 20);
  assert.equal(prev.json.date, '2030-01-31');
  const r = await call('activos-fijos/depreciacion', 'POST', { user: A.owner, body: { companyId: A.companyId, month: '2030-01' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.entryId, 'depreciacion-2030-01');
  const entry = (await adminDb.collection('companies').doc(A.companyId).collection('journal_entries').doc('depreciacion-2030-01').get()).data()!;
  assert.equal(entry.status, 'POSTED');
  assert.equal(entry.date, '2030-01-31');
  const otra = await call('activos-fijos/depreciacion', 'POST', { user: A.owner, body: { companyId: A.companyId, month: '2030-01' } });
  assert.equal(otra.status, 409);
  const lista = await call('activos-fijos', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(lista.json.assets.find((a: any) => a.id === assetId).acumulada, 20);
});

test('con depreciación registrada solo cambia el nombre; montos y cuentas quedan', async () => {
  const r = await call('activos-fijos', 'PATCH', { user: A.owner, body: { companyId: A.companyId, id: assetId, nombre: 'Estanterías', costo: 9999 } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.limited, true);
  const doc = (await adminDb.collection('companies').doc(A.companyId).collection('activos_fijos').doc(assetId).get()).data()!;
  assert.equal(doc.nombre, 'Estanterías');
  assert.equal(doc.costo, 2400);
});

test('revertir la depreciación con la misma fecha y volver a generarla', async () => {
  const r = await call('activos-fijos/depreciacion', 'DELETE', { user: A.owner, body: { companyId: A.companyId, month: '2030-01' } });
  assert.equal(r.status, 200, r.text);
  const reverso = (await adminDb.collection('companies').doc(A.companyId).collection('journal_entries').doc(r.json.reversalId).get()).data()!;
  assert.equal(reverso.date, '2030-01-31');
  const lista = await call('activos-fijos', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(lista.json.assets.find((a: any) => a.id === assetId).acumulada, 0);
  const otra = await call('activos-fijos/depreciacion', 'POST', { user: A.owner, body: { companyId: A.companyId, month: '2030-01' } });
  assert.equal(otra.status, 200, otra.text);
  assert.equal(otra.json.entryId, 'depreciacion-2030-01-2');
});

test('no registra en un mes cerrado', async () => {
  await adminDb.collection('companies').doc(A.companyId).collection('closed_periods').doc('2030-02').set({ periodId: '2030-02', status: 'CLOSED' });
  const r = await call('activos-fijos/depreciacion', 'POST', { user: A.owner, body: { companyId: A.companyId, month: '2030-02' } });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /cerrado/);
});

test('importar: todo o nada, con el error de cada fila', async () => {
  const malo = await call('activos-fijos/importar', 'POST', {
    user: A.owner,
    body: {
      companyId: A.companyId,
      rows: [
        { row: 2, nombre: 'Escritorio', categoria: 'Muebles y enseres', fechaUso: '2029-05-01', costo: 300, vidaUtilAnios: 10 },
        { row: 3, nombre: 'Nave espacial', categoria: 'naves', fechaUso: '2029-05-01', costo: 1, vidaUtilAnios: 1 },
      ],
    },
  });
  assert.equal(malo.status, 400);
  assert.deepEqual(malo.json.errors.map((e: any) => e.row), [3]);
  const bien = await call('activos-fijos/importar', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, rows: [{ row: 2, nombre: 'Escritorio', categoria: 'muebles', fechaUso: '2029-05-01', costo: 300, vidaUtilAnios: 10 }] },
  });
  assert.equal(bien.status, 200, bien.text);
  assert.equal(bien.json.count, 1);
});

test('otra empresa no ve ni toca los activos de A', async () => {
  const ver = await call('activos-fijos', 'GET', { user: B.owner, query: { companyId: A.companyId } });
  assert.equal(ver.status, 403);
  const editar = await call('activos-fijos', 'PATCH', { user: B.owner, body: { companyId: A.companyId, id: assetId, nombre: 'x' } });
  assert.equal(editar.status, 403);
  const dep = await call('activos-fijos/depreciacion', 'POST', { user: B.owner, body: { companyId: A.companyId, month: '2030-03' } });
  assert.equal(dep.status, 403);
  const propio = await call('activos-fijos', 'PATCH', { user: B.owner, body: { companyId: B.companyId, id: assetId, nombre: 'x' } });
  assert.equal(propio.status, 404, 'el id de A no existe en B');
});
