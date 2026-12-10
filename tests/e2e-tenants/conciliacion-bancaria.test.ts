/** Conciliación bancaria por API: libros del mes, cierre solo si todo cuadra, tránsito al mes siguiente y aislamiento. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let saldoAntes = 0;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const ref = adminDb.collection('companies').doc(A.companyId);
  const asiento = async (id: string, date: string, banco: number, otra: string) => {
    await ref.collection('journal_entries').doc(id).set({ date, status: 'POSTED', description: id });
    await ref.collection('journal_lines').add({ entryId: id, accountId: '1100', accountCode: '1100', accountName: 'Bancos', debe: banco > 0 ? banco : 0, haber: banco < 0 ? -banco : 0 });
    await ref.collection('journal_lines').add({ entryId: id, accountId: otra, accountCode: otra, accountName: otra, debe: banco < 0 ? -banco : 0, haber: banco > 0 ? banco : 0 });
  };
  await asiento('cobro-1', '2032-03-03', 1250, '1200');
  await asiento('cheque-452', '2032-03-30', -850, '2000');
  const r = await call('conciliacion', 'GET', { user: A.owner, query: { companyId: A.companyId, accountId: '1100', month: '2032-02' } });
  saldoAntes = r.json.bookBalance;
});

const movimientos = [
  { row: 2, date: '2032-03-03', concept: 'Transf. recibida', document: '', amount: 1250, balance: null },
  { row: 3, date: '2032-03-31', concept: 'Comisión mantenimiento', document: '', amount: -4.5, balance: null },
];

test('libros del mes: saldo y movimientos por conciliar de la cuenta', async () => {
  const r = await call('conciliacion', 'GET', { user: A.owner, query: { companyId: A.companyId, accountId: '1100', month: '2032-03' } });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.bankAccounts.some((a: any) => a.id === '1100' && a.likelyBank));
  assert.equal(Math.round((r.json.bookBalance - saldoAntes) * 100), 40000, '+1250 −850');
  assert.deepEqual(r.json.bookMovements.map((m: any) => m.amount).sort(), [-850, 1250]);
});

test('no cierra con movimientos del banco sin asiento ni con diferencia', async () => {
  const lineas = (await call('conciliacion', 'GET', { user: A.owner, query: { companyId: A.companyId, accountId: '1100', month: '2032-03' } })).json.bookMovements;
  const cobro = lineas.find((l: any) => l.amount === 1250).lineId;
  const saldoLibros = saldoAntes + 400;
  const sinAsiento = await call('conciliacion', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, accountId: '1100', month: '2032-03', bankBalance: saldoLibros + 850 - 4.5, movements: movimientos, pairs: [{ bankRow: 2, lineIds: [cobro] }] },
  });
  assert.equal(sinAsiento.status, 400);
  assert.match(sinAsiento.json.error, /sin asiento/);
  const montoMalo = await call('conciliacion', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, accountId: '1100', month: '2032-03', bankBalance: 1, movements: movimientos.slice(0, 1), pairs: [{ bankRow: 2, lineIds: [lineas.find((l: any) => l.amount === -850).lineId] }] },
  });
  assert.equal(montoMalo.status, 400, 'pareja con montos distintos');
});

test('con la comisión registrada cierra; el cheque queda en tránsito y pasa al mes siguiente', async () => {
  const ref = adminDb.collection('companies').doc(A.companyId);
  await ref.collection('journal_entries').doc('comision').set({ date: '2032-03-31', status: 'POSTED', description: 'Comisión' });
  await ref.collection('journal_lines').add({ entryId: 'comision', accountId: '1100', accountCode: '1100', accountName: 'Bancos', debe: 0, haber: 4.5 });
  await ref.collection('journal_lines').add({ entryId: 'comision', accountId: '5300', accountCode: '5300', accountName: 'Gasto', debe: 4.5, haber: 0 });
  const libros = (await call('conciliacion', 'GET', { user: A.owner, query: { companyId: A.companyId, accountId: '1100', month: '2032-03' } })).json;
  const id = (monto: number) => libros.bookMovements.find((l: any) => l.amount === monto).lineId;
  const cerrar = (extra: Record<string, unknown> = {}) =>
    call('conciliacion', 'POST', {
      user: A.contador,
      body: {
        companyId: A.companyId,
        accountId: '1100',
        month: '2032-03',
        fileName: 'estado-marzo.xlsx',
        bankBalance: Math.round((libros.bookBalance + 850) * 100) / 100,
        movements: movimientos,
        pairs: [
          { bankRow: 2, lineIds: [id(1250)] },
          { bankRow: 3, lineIds: [id(-4.5)] },
        ],
        ...extra,
      },
    });
  const malSaldo = await cerrar({ bankBalance: 1 });
  assert.equal(malSaldo.status, 400);
  assert.match(malSaldo.json.error, /Diferencia/);
  const ok = await cerrar();
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.inTransit, -850);
  assert.equal((await cerrar()).status, 409, 'no se cierra dos veces');

  const abril = await call('conciliacion', 'GET', { user: A.owner, query: { companyId: A.companyId, accountId: '1100', month: '2032-04' } });
  assert.deepEqual(abril.json.bookMovements.map((m: any) => m.amount), [-850], 'solo el cheque en tránsito pasa a abril');
  const marzo = await call('conciliacion', 'GET', { user: A.owner, query: { companyId: A.companyId, accountId: '1100', month: '2032-03' } });
  assert.equal(marzo.json.closed.matched, 2);
});

test('solo se reabre la última conciliación', async () => {
  const ref = adminDb.collection('companies').doc(A.companyId).collection('conciliaciones');
  await ref.doc('1100_2032-04').set({ accountId: '1100', month: '2032-04', status: 'CLOSED', matchedLineIds: [] });
  const marzo = await call('conciliacion', 'DELETE', { user: A.owner, body: { companyId: A.companyId, accountId: '1100', month: '2032-03' } });
  assert.equal(marzo.status, 409);
  assert.equal((await call('conciliacion', 'DELETE', { user: A.owner, body: { companyId: A.companyId, accountId: '1100', month: '2032-04' } })).status, 200);
  assert.equal((await call('conciliacion', 'DELETE', { user: A.owner, body: { companyId: A.companyId, accountId: '1100', month: '2032-03' } })).status, 200);
});

test('otra empresa no ve ni cierra la conciliación de A', async () => {
  assert.equal((await call('conciliacion', 'GET', { user: B.owner, query: { companyId: A.companyId, accountId: '1100', month: '2032-03' } })).status, 403);
  const r = await call('conciliacion', 'POST', { user: B.owner, body: { companyId: A.companyId, accountId: '1100', month: '2032-05', bankBalance: 0, movements: movimientos, pairs: [] } });
  assert.equal(r.status, 403);
});
