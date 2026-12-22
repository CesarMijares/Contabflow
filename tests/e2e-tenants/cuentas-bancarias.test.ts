/** Cuentas bancarias (O-26): registro, usos, y que cada pago y cobro mueva la cuenta correcta. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const HOY = hoyEcuador();
const RUTA = 'cuentas-bancarias';
const company = () => adminDb.collection('companies').doc(A.companyId);
const contar = async (c: string) => (await company().collection(c).get()).size;
const api = (method: 'POST' | 'PATCH', body: Record<string, unknown>, user = A.contador) => call(RUTA, method, { user, body: { companyId: A.companyId, ...body } });
const ver = async (query = {}) => {
  const r = await call(RUTA, 'GET', { user: A.contador, query: { companyId: A.companyId, ...query } });
  assert.equal(r.status, 200, r.text);
  return r.json;
};
const lineas = async (entryId: string) => (await company().collection('journal_lines').where('entryId', '==', entryId).get()).docs.map((d) => d.data()!);
const banco = { tipo: 'banco', nombre: 'Cooperativa Oscus', clase: 'ahorros', numero: '0012345678' };
let coop: { id: string; accountId: string; code: string };

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  await company().collection('compras').doc('c1').set({ companyId: A.companyId, proveedorNombre: 'Prov', numeroDocumento: '001-001-000000001', formaPago: 'credito', total: 300, pagosTotal: 0, saldoPendiente: 300, estado: 'Pendiente', fecha: HOY });
  await company().collection('facturas').doc('f1').set({ companyId: A.companyId, numero: '001-001-000000009', clienteNombre: 'Cli', fechaEmision: HOY, subtotal: 100, ivaTotal: 0, total: 100, cobrosTotal: 0, saldoPendiente: 100, estado: 'Emitida', estadoPago: 'Pendiente', estadoSRI: 'AUTORIZADO', journalEntryId: 'x', items: [] });
});

test('una empresa sin registrar ve sus cuentas del plan, y nadie de otra empresa', async () => {
  const d = await ver();
  assert.ok(d.cuentas.some((c: any) => c.accountId === '1100' && !c.id));
  assert.equal(d.sugeridas.proveedores, '1100');
  assert.equal((await api('POST', banco, B.owner)).status, 403);
  assert.equal((await call(RUTA, 'GET', { user: B.owner, query: { companyId: A.companyId } })).status, 403);
});

test('registrar crea la cuenta contable y ningún asiento; un uso queda en una sola cuenta', async () => {
  const antes = [await contar('journal_entries'), await contar('journal_lines'), await contar('chart_of_accounts')];
  assert.equal((await api('POST', { ...banco, numero: '1' })).status, 400);
  assert.equal((await api('POST', { ...banco, accountId: '1200' })).status, 400, 'no se enlaza a cuentas por cobrar');
  assert.deepEqual([await contar('journal_entries'), await contar('journal_lines'), await contar('chart_of_accounts')], antes);
  const r = await api('POST', { ...banco, saldoEstado: 3000, saldoFecha: HOY, usos: ['proveedores', 'cobros'] });
  assert.equal(r.status, 200, r.text);
  coop = r.json;
  assert.deepEqual([await contar('journal_entries'), await contar('journal_lines'), await contar('chart_of_accounts')], [antes[0], antes[1], antes[2] + 1]);
  const cuenta = (await company().collection('chart_of_accounts').doc(coop.accountId).get()).data()!;
  assert.deepEqual([cuenta.type, cuenta.nature, cuenta.name], ['ASSET', 'DEBIT', 'Cooperativa Oscus ahorros ····5678']);
  assert.equal((await api('POST', banco)).status, 409);
  const d = await ver();
  assert.deepEqual(d.usos, { proveedores: coop.accountId, cobros: coop.accountId });
  assert.equal(d.sugeridas.nomina, '1100', 'los usos sin asignar siguen igual');
});

test('pagos y cobros usan la cuenta del uso, o la elegida en la operación', async () => {
  const pagar = (payments: unknown) => call('accounts-payable/pay', 'POST', { user: A.contador, body: { companyId: A.companyId, compraId: 'c1', date: HOY, payments } });
  const p = await pagar([{ method: 'transferencia', amount: 100 }, { method: 'transferencia', amount: 50, cuentaId: '1100' }]);
  assert.equal(p.status, 200, p.text);
  const haber = (await lineas(p.json.entryId)).filter((l) => l.haber > 0).map((l) => [l.accountId, l.haber]);
  assert.deepEqual(haber.sort(), [[coop.accountId, 100], ['1100', 50]].sort());
  const mala = await pagar([{ method: 'transferencia', amount: 10, cuentaId: '1200' }]);
  assert.equal(mala.status, 400);
  assert.match(mala.json.error, /cuenta elegida/);
  const c = await call('accounts-receivable/collect', 'POST', { user: A.contador, body: { companyId: A.companyId, facturaId: 'f1', amount: 100, date: HOY, method: 'transferencia' } });
  assert.equal(c.status, 200, c.text);
  assert.equal((await lineas(c.json.entryId)).find((l) => l.debe > 0)!.accountId, coop.accountId);
  const d = await ver();
  assert.equal(d.cuentas.find((x: any) => x.id === coop.id).saldo, 0);
  const t = await call('tesoreria/summary', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.ok(t.json.bancos.some((b: any) => b.id === coop.accountId && b.saldo === 0));
});

test('la tarjeta de crédito es una deuda y el pago con ella no toca el banco', async () => {
  const r = await api('POST', { tipo: 'tarjeta', nombre: 'Visa Pichincha', numero: '4417' });
  assert.equal(r.status, 200, r.text);
  assert.equal((await company().collection('chart_of_accounts').doc(r.json.accountId).get()).data()!.type, 'LIABILITY');
  const p = await call('accounts-payable/pay', 'POST', { user: A.contador, body: { companyId: A.companyId, compraId: 'c1', date: HOY, payments: [{ method: 'tarjeta_credito', amount: 25 }] } });
  assert.equal(p.status, 200, p.text);
  assert.equal((await lineas(p.json.entryId)).find((l) => l.haber > 0)!.accountId, r.json.accountId);
  assert.equal((await ver()).cuentas.find((x: any) => x.id === r.json.id).saldo, 25, 'se muestra como deuda positiva');
  assert.equal((await api('PATCH', { id: r.json.id, activa: false })).status, 409, 'con deuda no se desactiva');
});

test('cambiar un uso, editar y desactivar', async () => {
  assert.equal((await api('PATCH', { uso: 'nomina', accountId: coop.accountId })).status, 200);
  assert.equal((await api('PATCH', { uso: 'efectivo', accountId: coop.accountId })).status, 400, 'el efectivo no sale de un banco');
  const n = await ver();
  assert.equal(n.sugeridas.nomina, coop.accountId);
  assert.equal((await api('PATCH', { id: coop.id, ...banco, nombre: 'Coop. Oscus', usos: ['nomina'] })).status, 200);
  assert.deepEqual((await ver()).usos, { nomina: coop.accountId });
  assert.equal((await api('PATCH', { id: coop.id, activa: false })).status, 200);
  const d = await ver();
  assert.deepEqual([d.usos, d.sugeridas.nomina], [{}, '1100']);
});
