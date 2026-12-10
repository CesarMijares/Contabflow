/** Cierre del ejercicio por API: vista previa, registro, efecto en estados financieros, reverso y aislamiento. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let year: number;
let equityId: string;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  // El seed deja 2025 ya cerrado a mano; se arma un 2026 con una venta y un gasto.
  year = 2026;
  const ref = adminDb.collection('companies').doc(A.companyId);
  const asiento = async (id: string, date: string, lineas: Array<[string, number, number]>) => {
    await ref.collection('journal_entries').doc(id).set({ date, status: 'POSTED', description: id, reference: { module: 'manual' } });
    for (const [code, debe, haber] of lineas) {
      await ref.collection('journal_lines').add({ entryId: id, accountId: code, accountCode: code, accountName: code, debe, haber });
    }
  };
  await asiento('venta-2026', '2026-05-10', [['1100', 1000, 0], ['4100', 0, 1000]]);
  await asiento('arriendo-2026', '2026-06-30', [['5300', 400, 0], ['1100', 0, 400]]);
});

const estados = async () =>
  (await call('reports/financial-statements', 'GET', { user: A.owner, query: { companyId: A.companyId, reportDate: `${year}-12-31` } })).json;

test('la vista previa muestra el resultado y propone cuenta de patrimonio', async () => {
  const r = await call('periodos/cierre-ejercicio', 'GET', { user: A.owner, query: { companyId: A.companyId, year: String(year) } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.rows.length, 2);
  assert.equal(r.json.netIncome, 600);
  assert.equal(r.json.checks.trialDifference, 0);
  assert.equal(r.json.activeClosing, null);
  assert.ok(r.json.equityAccounts.length > 0);
  equityId = r.json.suggestedEquityId ?? r.json.equityAccounts[0].id;
  const fs = await estados();
  assert.equal(Math.round(fs.netIncome * 100), Math.round(r.json.netIncome * 100), 'mismo resultado que el Estado de Resultados');
});

test('cierra, no cambia el Estado de Resultados ni descuadra el balance, y no se cierra dos veces', async () => {
  const antes = await estados();
  const r = await call('periodos/cierre-ejercicio', 'POST', { user: A.contador, body: { companyId: A.companyId, year, equityAccountId: equityId } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.entryId, `cierre-${year}`);
  const despues = await estados();
  assert.equal(Math.round(despues.netIncome * 100), Math.round(antes.netIncome * 100));
  assert.equal(despues.difference, 0);
  assert.equal(Math.round(despues.totals.equity * 100), Math.round(antes.totals.equity * 100));

  const otra = await call('periodos/cierre-ejercicio', 'POST', { user: A.owner, body: { companyId: A.companyId, year, equityAccountId: equityId } });
  assert.equal(otra.status, 409);
  const generico = await call('accounting/reverse-entry', 'POST', { user: A.owner, body: { companyId: A.companyId, entryId: `cierre-${year}` } });
  assert.equal(generico.status, 400, 'el cierre solo se revierte desde Periodos');
});

test('otra empresa no ve ni toca el cierre de A', async () => {
  const ver = await call('periodos/cierre-ejercicio', 'GET', { user: B.owner, query: { companyId: A.companyId, year: String(year) } });
  assert.equal(ver.status, 403);
  const revertir = await call('periodos/cierre-ejercicio', 'DELETE', { user: B.owner, body: { companyId: A.companyId, year } });
  assert.equal(revertir.status, 403);
});

test('revertir deja todo como antes y permite volver a cerrar con otro asiento', async () => {
  const cerrado = await estados();
  const r = await call('periodos/cierre-ejercicio', 'DELETE', { user: A.owner, body: { companyId: A.companyId, year } });
  assert.equal(r.status, 200, r.text);
  const original = (await adminDb.collection('companies').doc(A.companyId).collection('journal_entries').doc(`cierre-${year}`).get()).data()!;
  assert.equal(original.status, 'REVERSED');
  const reverso = (await adminDb.collection('companies').doc(A.companyId).collection('journal_entries').doc(r.json.reversalId).get()).data()!;
  assert.equal(reverso.date, `${year}-12-31`, 'misma fecha que el cierre');
  const tras = await estados();
  assert.equal(Math.round(tras.netIncome * 100), Math.round(cerrado.netIncome * 100));
  assert.equal(tras.difference, 0);

  const otra = await call('periodos/cierre-ejercicio', 'POST', { user: A.owner, body: { companyId: A.companyId, year, equityAccountId: equityId } });
  assert.equal(otra.status, 200, otra.text);
  assert.equal(otra.json.entryId, `cierre-${year}-2`);
});

test('no cierra con borradores ni con diciembre cerrado', async () => {
  await call('periodos/cierre-ejercicio', 'DELETE', { user: A.owner, body: { companyId: A.companyId, year } });
  const ref = adminDb.collection('companies').doc(A.companyId).collection('journal_entries').doc('borrador-x');
  await ref.set({ date: `${year}-06-01`, status: 'DRAFT' });
  const conBorrador = await call('periodos/cierre-ejercicio', 'POST', { user: A.owner, body: { companyId: A.companyId, year, equityAccountId: equityId } });
  assert.equal(conBorrador.status, 400);
  assert.match(conBorrador.json.error, /borrador/);
  await ref.delete();
  await adminDb.collection('companies').doc(A.companyId).collection('closed_periods').doc(`${year}-12`).set({ periodId: `${year}-12`, status: 'CLOSED' });
  const cerrado = await call('periodos/cierre-ejercicio', 'POST', { user: A.owner, body: { companyId: A.companyId, year, equityAccountId: equityId } });
  assert.equal(cerrado.status, 400);
  assert.match(cerrado.json.error, /cerrado/);
});
