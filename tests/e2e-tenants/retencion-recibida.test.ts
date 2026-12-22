/** Retención que hace el cliente (H-25): saldo, asiento, crédito tributario, 104, resumen y reverso. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { findSalesAccounts } from '@/lib/sales-accounts';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const HOY = hoyEcuador();
const ID = 'fac-retencion';
const company = () => adminDb.collection('companies').doc(A.companyId);
const factura = async () => (await company().collection('facturas').doc(ID).get()).data()!;
const contar = async (c: string) => (await company().collection(c).get()).size;
const lineas = [
  { impuesto: '1', codigo: '312', baseImponible: 4540, porcentaje: 2, valorRetenido: 90.8 },
  { impuesto: '2', codigo: '1', baseImponible: 369, porcentaje: 30, valorRetenido: 110.7 },
];
const registrar = (extra: Record<string, unknown> = {}, user = A.contador) =>
  call('accounts-receivable/withholding', 'POST', {
    user,
    body: { companyId: A.companyId, facturaId: ID, numero: '001-001-000000045', fecha: HOY, autorizacion: '1234567890', lineas, ...extra },
  });
const f104 = async (extra = {}) => {
  const r = await call('tributos-sri/form104/generate', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, year: Number(HOY.slice(0, 4)), month: Number(HOY.slice(5, 7)), ...extra },
  });
  assert.equal(r.status, 200, r.text);
  return r.json;
};
const cobradoMes = async () => (await call('dashboard/summary', 'GET', { user: A.contador, query: { companyId: A.companyId } })).json.monthCollections;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  await company().collection('facturas').doc(ID).set({
    companyId: A.companyId, numero: '001-001-000000131', clienteId: A.ids.clientes[0], clienteNombre: 'Supermercado La Floresta S.A.',
    clienteIdentificacion: '1899911047001', fechaEmision: HOY, subtotal: 4540, ivaTotal: 369, total: 4909, cobrosTotal: 0,
    saldoPendiente: 4909, estado: 'Emitida', estadoPago: 'Pendiente', estadoSRI: 'AUTORIZADO', journalEntryId: 'asiento-x', items: [],
  });
});

test('un dato malo no deja asientos ni cuentas nuevas', async () => {
  const antes = [await contar('journal_entries'), await contar('chart_of_accounts')];
  assert.equal((await registrar({ numero: '45' })).status, 400);
  assert.equal((await registrar({ autorizacion: '12' })).status, 400);
  assert.equal((await registrar({ fecha: '2020-01-01' })).status, 400);
  assert.equal((await registrar({ fecha: '2999-01-01' })).status, 400);
  assert.equal((await registrar({ lineas: [] })).status, 400);
  assert.equal(await contar('journal_entries'), antes[0]);
  assert.equal((await registrar({}, B.owner)).status, 403);
});

test('baja el saldo, crea el asiento y las cuentas de crédito, y no se repite', async () => {
  const cobradoAntes = await cobradoMes();
  const r = await registrar();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.saldoPendiente, 4707.5);
  const f = await factura();
  assert.deepEqual([f.saldoPendiente, f.retencionesTotal, f.estadoPago], [4707.5, 201.5, 'Pendiente']);
  const ls = (await company().collection('journal_lines').where('entryId', '==', r.json.entryId).get()).docs.map((d) => d.data());
  const cxc = (await findSalesAccounts(A.companyId)).receivable!;
  assert.deepEqual(ls.map((l) => [l.debe, l.haber]).sort(), [[0, 201.5], [110.7, 0], [90.8, 0]].sort());
  assert.equal(ls.find((l) => l.haber > 0)!.accountId, cxc.id, 'usa la misma cuenta por cobrar que la factura');
  assert.equal((await registrar()).status, 409);
  const otra = await registrar({ numero: '001-001-000000099' });
  assert.equal(otra.status, 409, 'tampoco con otro número (O-22)');
  assert.match(otra.json.error, /ya tiene registrada la retención 001-001-000000045/);
  // No es dinero cobrado.
  assert.equal(await cobradoMes(), cobradoAntes);
});

test('el IVA retenido llega solo al casillero 609, salvo que se escriba otro', async () => {
  const auto = await f104();
  assert.equal(auto.retIvaRegistradas, 110.7);
  assert.equal(auto.result.resumen.cas609, 110.7);
  assert.equal((await f104({ retIvaRecibidas: 50 })).result.resumen.cas609, 50);
});

test('con la retención, el cobro del neto deja la factura pagada; el reverso devuelve el saldo', async () => {
  const demas = await call('accounts-receivable/collect', 'POST', { user: A.contador, body: { companyId: A.companyId, facturaId: ID, amount: 4909, date: HOY, method: 'transferencia' } });
  assert.equal(demas.status, 400);
  const neto = await call('accounts-receivable/collect', 'POST', { user: A.contador, body: { companyId: A.companyId, facturaId: ID, amount: 4707.5, date: HOY, method: 'transferencia' } });
  assert.equal(neto.status, 200, neto.text);
  assert.equal((await factura()).estadoPago, 'Pagada');

  const pago = (await company().collection('payments_receivable').where('facturaId', '==', ID).get()).docs.find((d) => d.data().method === 'retencion')!;
  const rev = await call('accounts-receivable/payments/[paymentId]/reverse', 'POST', { user: A.contador, params: { paymentId: pago.id }, body: { companyId: A.companyId } });
  assert.equal(rev.status, 200, rev.text);
  const f = await factura();
  assert.deepEqual([f.saldoPendiente, f.retencionesTotal, f.cobrosTotal], [201.5, 0, 4707.5]);
  assert.equal((await f104()).retIvaRegistradas, 0);
  // Reversada, se puede volver a registrar.
  assert.equal((await registrar()).status, 200);
});

test('no se registra en un período cerrado', async () => {
  const ref = company().collection('closed_periods').doc(HOY.slice(0, 7));
  await ref.set({ periodId: HOY.slice(0, 7) });
  const r = await registrar({ numero: '001-001-000000046' });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /cerrado/);
  await ref.delete();
});
