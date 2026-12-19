/** Asiento de apertura por API: valida en el servidor, no duplica, respeta períodos y empresas. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let activo: { id: string; code: string };
let patrimonio: { id: string; code: string };
let ingreso: { code: string };

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const snap = await adminDb.collection('companies').doc(A.companyId).collection('chart_of_accounts').get();
  const cuentas = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).filter((c) => c.acceptsEntries !== false && c.isActive !== false);
  activo = cuentas.find((c) => c.type === 'ASSET')!;
  patrimonio = cuentas.find((c) => c.type === 'EQUITY')!;
  ingreso = cuentas.find((c) => c.type === 'INCOME')!;
  assert.ok(activo && patrimonio && ingreso, 'el plan de cuentas sembrado tiene activo, patrimonio e ingreso');
});

const filas = () => [
  { row: 2, code: activo.code, debe: 1500, haber: 0 },
  { row: 3, code: patrimonio.code, debe: 0, haber: 1500 },
];
const registrar = (user: Tenant['owner'], body: Record<string, unknown>) =>
  call('accounting/opening-balance', 'POST', { user, body: { companyId: A.companyId, year: 2030, date: '2030-01-01', rows: filas(), ...body } });

test('registra el asiento de apertura con id fijo y queda en la auditoría', async () => {
  const r = await registrar(A.owner, {});
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.entryId, 'apertura-2030');
  const entry = (await adminDb.collection('companies').doc(A.companyId).collection('journal_entries').doc('apertura-2030').get()).data()!;
  assert.equal(entry.status, 'POSTED');
  assert.equal(entry.reference.module, 'apertura');
  assert.ok(entry.createdAt, 'tiene fecha de creación');
  const lineas = await adminDb.collection('companies').doc(A.companyId).collection('journal_lines').where('entryId', '==', 'apertura-2030').get();
  assert.equal(lineas.size, 2);
});

test('no duplica: pide confirmación y reemplaza las líneas solo si se confirma', async () => {
  const otra = await registrar(A.owner, {});
  assert.equal(otra.status, 409);
  const reemplazo = await registrar(A.contador, {
    replace: true,
    rows: [
      { row: 2, code: activo.code, debe: 900, haber: 0 },
      { row: 3, code: patrimonio.code, debe: 0, haber: 900 },
    ],
  });
  assert.equal(reemplazo.status, 200, reemplazo.text);
  assert.equal(reemplazo.json.replaced, true);
  const lineas = await adminDb.collection('companies').doc(A.companyId).collection('journal_lines').where('entryId', '==', 'apertura-2030').get();
  assert.deepEqual(lineas.docs.map((d) => d.data().debe + d.data().haber).sort(), [900, 900]);
});

test('el servidor vuelve a validar: descuadre, cuentas de resultados y fecha de otro año', async () => {
  const descuadre = await registrar(A.owner, { year: 2031, date: '2031-01-01', rows: [{ row: 2, code: activo.code, debe: 10, haber: 0 }] });
  assert.equal(descuadre.status, 400);
  const resultados = await registrar(A.owner, {
    year: 2031,
    date: '2031-01-01',
    rows: [
      { row: 2, code: activo.code, debe: 10, haber: 0 },
      { row: 3, code: ingreso.code, debe: 0, haber: 10 },
    ],
  });
  assert.equal(resultados.status, 400);
  const fecha = await registrar(A.owner, { year: 2031, date: '2030-06-01' });
  assert.equal(fecha.status, 400);
});

test('no registra en un período cerrado', async () => {
  await adminDb.collection('companies').doc(A.companyId).collection('closed_periods').doc('2032-01').set({ periodId: '2032-01', status: 'CLOSED' });
  const r = await registrar(A.owner, { year: 2032, date: '2032-01-01' });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /cerrado/);
});

test('otra empresa no puede registrar ni consultar la apertura de A', async () => {
  const r = await registrar(B.owner, { year: 2033, date: '2033-01-01' });
  assert.equal(r.status, 403);
  const ver = await call('accounting/opening-balance', 'GET', { user: B.owner, query: { companyId: A.companyId, year: '2030' } });
  assert.equal(ver.status, 403);
  const propio = await call('accounting/opening-balance', 'GET', { user: A.owner, query: { companyId: A.companyId, year: '2030' } });
  assert.equal(propio.json.existing.entryId, 'apertura-2030');
});
