/** Conciliación tributaria por API: libros, borrador, provisión, enlace con el cierre, reverso y aislamiento. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const year = 2026;
const ajustes = { taxpayer: 'sociedad', hasWorkers: true, nonDeductibles: [{ concept: 'Multa SRI', amount: 100 }] };

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const ref = adminDb.collection('companies').doc(A.companyId);
  const cuentas: Array<[string, string, string]> = [
    ['1.1.4.05', 'Retenciones IR por cobrar', 'ASSET'],
    ['2.1.5.01', 'Participación trabajadores por pagar', 'LIABILITY'],
    ['2.1.4.03', 'Impuesto a la renta por pagar', 'LIABILITY'],
    ['5.2.10', '15% Participación trabajadores', 'EXPENSE'],
    ['5.2.11', 'Impuesto a la renta', 'EXPENSE'],
  ];
  for (const [code, name, type] of cuentas) {
    await ref.collection('chart_of_accounts').doc(code).set({ code, name, type, acceptsEntries: true, isActive: true, level: 4 });
  }
  const asiento = async (id: string, date: string, lineas: Array<[string, number, number]>) => {
    await ref.collection('journal_entries').doc(id).set({ date, status: 'POSTED', description: id, reference: { module: 'manual' } });
    for (const [code, debe, haber] of lineas) {
      await ref.collection('journal_lines').add({ entryId: id, accountId: code, accountCode: code, accountName: code, debe, haber });
    }
  };
  await asiento('venta-2026', '2026-05-10', [['1100', 980, 0], ['1.1.4.05', 20, 0], ['4100', 0, 1000]]);
  await asiento('arriendo-2026', '2026-06-30', [['5300', 400, 0], ['1100', 0, 400]]);
});

const ver = async (user = A.owner) =>
  call('conciliacion-tributaria', 'GET', { user, query: { companyId: A.companyId, year: String(year) } });
const estados = async () =>
  (await call('reports/financial-statements', 'GET', { user: A.owner, query: { companyId: A.companyId, reportDate: `${year}-12-31` } })).json;

test('lee los libros, propone sociedad por el RUC y sugiere las cuentas', async () => {
  const r = await ver();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.profile.taxpayer, 'sociedad');
  assert.equal(r.json.books.accountingProfit, 600);
  assert.equal(r.json.books.withholdingsBalance, 20);
  assert.equal(r.json.accounts.laborExpense, '5.2.10');
  assert.equal(r.json.accounts.taxPayable, '2.1.4.03');
  assert.equal(r.json.reconciliation.laborShare, 90);
  assert.equal(r.json.activeProvision, null);
});

test('guarda el borrador con los ajustes', async () => {
  const r = await call('conciliacion-tributaria', 'PUT', { user: A.contador, body: { companyId: A.companyId, year, inputs: ajustes } });
  assert.equal(r.status, 200, r.text);
  const g = await ver();
  assert.deepEqual(g.json.inputs.nonDeductibles, [{ concept: 'Multa SRI', amount: 100 }]);
  // 600 − 90 + 100 = 610 × 25% = 152,50; menos 20 de retenciones = 132,50
  assert.equal(g.json.reconciliation.incomeTax, 152.5);
  assert.equal(g.json.reconciliation.payable, 132.5);
});

test('registra la provisión: cuadra, baja la utilidad y el cierre la detecta', async () => {
  const antes = await estados();
  const r = await call('conciliacion-tributaria', 'POST', { user: A.contador, body: { companyId: A.companyId, year, inputs: ajustes } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.entryId, `provision-ir-${year}`);
  const despues = await estados();
  assert.equal(Math.round((antes.netIncome - despues.netIncome) * 100), 24250, 'menos 90 + 152,50');
  assert.equal(despues.difference, 0);

  const g = await ver();
  assert.equal(g.json.activeProvision.entryId, `provision-ir-${year}`);
  assert.equal(g.json.books.accountingProfit, 600, 'la utilidad contable no incluye la propia provisión');
  assert.equal(g.json.books.withholdingsBalance, 20, 'ni las retenciones que compensó');

  const cierre = await call('periodos/cierre-ejercicio', 'GET', { user: A.owner, query: { companyId: A.companyId, year: String(year) } });
  assert.equal(cierre.json.checks.laborShare, 90);
  assert.equal(cierre.json.checks.incomeTax, 152.5);
});

test('no se registra dos veces ni se revierte desde el Libro Diario', async () => {
  const otra = await call('conciliacion-tributaria', 'POST', { user: A.owner, body: { companyId: A.companyId, year, inputs: ajustes } });
  assert.equal(otra.status, 409);
  const generico = await call('accounting/reverse-entry', 'POST', { user: A.owner, body: { companyId: A.companyId, entryId: `provision-ir-${year}` } });
  assert.equal(generico.status, 400);
});

test('otra empresa no ve ni toca la conciliación de A', async () => {
  assert.equal((await ver(B.owner)).status, 403);
  const p = await call('conciliacion-tributaria', 'POST', { user: B.owner, body: { companyId: A.companyId, year, inputs: ajustes } });
  assert.equal(p.status, 403);
  const d = await call('conciliacion-tributaria', 'DELETE', { user: B.owner, body: { companyId: A.companyId, year } });
  assert.equal(d.status, 403);
});

test('con el año cerrado no se revierte; tras revertir el cierre sí, y se puede registrar de nuevo', async () => {
  const pre = await call('periodos/cierre-ejercicio', 'GET', { user: A.owner, query: { companyId: A.companyId, year: String(year) } });
  const equityId = pre.json.suggestedEquityId ?? pre.json.equityAccounts[0].id;
  const cerrar = await call('periodos/cierre-ejercicio', 'POST', { user: A.owner, body: { companyId: A.companyId, year, equityAccountId: equityId } });
  assert.equal(cerrar.status, 200, cerrar.text);

  const bloqueada = await call('conciliacion-tributaria', 'DELETE', { user: A.owner, body: { companyId: A.companyId, year } });
  assert.equal(bloqueada.status, 409);
  const g = await ver();
  assert.equal(g.json.yearClosed, true);
  assert.equal(g.json.books.accountingProfit, 600, 'el asiento de cierre no cambia la utilidad del año');

  assert.equal((await call('periodos/cierre-ejercicio', 'DELETE', { user: A.owner, body: { companyId: A.companyId, year } })).status, 200);
  const rev = await call('conciliacion-tributaria', 'DELETE', { user: A.owner, body: { companyId: A.companyId, year } });
  assert.equal(rev.status, 200, rev.text);
  const original = (await adminDb.collection('companies').doc(A.companyId).collection('journal_entries').doc(`provision-ir-${year}`).get()).data()!;
  assert.equal(original.status, 'REVERSED');
  const fs = await estados();
  assert.equal(fs.netIncome, 600);
  assert.equal(fs.difference, 0);

  const otra = await call('conciliacion-tributaria', 'POST', { user: A.owner, body: { companyId: A.companyId, year, inputs: { ...ajustes, nonDeductibles: [] } } });
  assert.equal(otra.status, 200, otra.text);
  assert.equal(otra.json.entryId, `provision-ir-${year}-2`);
  assert.equal(otra.json.reconciliation.incomeTax, 127.5);
});
