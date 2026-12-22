/**
 * Ítem 47: las rutas que ahora leen solo lo necesario dan el mismo resultado que leyendo todo.
 * Cada prueba calcula lo esperado recorriendo la colección completa en la base simulada.
 */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
const company = () => adminDb.collection('companies').doc(A.companyId);
const cents = (n: unknown) => Math.round((Number(n) || 0) * 100);

before(async () => {
  A = await seedTenant(PERFIL_A);
  await seedTenant(PERFIL_B);
});

test('Resumen: cuentas por cobrar y por pagar iguales a las de leer todos los documentos', async () => {
  const facturas = (await company().collection('facturas').get()).docs.map((d) => d.data());
  const compras = (await company().collection('compras').get()).docs.map((d) => d.data());
  const porCobrar = facturas.filter((f) => !/anulad/i.test(`${f.estado} ${f.estadoPago}`)).reduce((s, f) => s + Math.max(cents(f.saldoPendiente), 0), 0);
  const porPagar = compras.filter((c) => !/anulad/i.test(String(c.estado))).reduce((s, c) => s + Math.max(cents(c.saldoPendiente), 0), 0);
  assert.ok(porCobrar > 0, 'la semilla deja diciembre por cobrar');

  const r = await call('dashboard/summary', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  assert.equal(cents(r.json.receivables), porCobrar);
  assert.equal(cents(r.json.payables), porPagar);
  assert.equal(r.json.pendingInvoices, facturas.filter((f) => cents(f.saldoPendiente) > 0).length);
  assert.ok(r.json.recentTransactions.length > 0 && r.json.recentTransactions.length <= 5);
});

test('Campana: el aviso de cuentas por cobrar sigue apareciendo', async () => {
  const r = await call('notificaciones', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  assert.ok(JSON.stringify(r.json).includes('system-receivables-pending'));
});

test('Detalle de factura: trae el asiento de la factura y el de su cobro', async () => {
  const facturaId = A.ids.facturas[0];
  const factura = (await company().collection('facturas').doc(facturaId).get()).data()!;
  const cobros = (await company().collection('payments_receivable').where('facturaId', '==', facturaId).get()).docs.map((d) => d.data());
  const r = await call('facturacion/[invoiceId]/detail', 'GET', { user: A.owner, params: { invoiceId: facturaId }, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  const ids = r.json.linkedEntries.map((e: any) => e.id);
  assert.ok(ids.includes(factura.journalEntryId), 'asiento de la factura');
  for (const c of cobros) assert.ok(ids.includes(c.journalEntryId), 'asiento del cobro');
});

test('Tesorería: el saldo de bancos coincide con todas las líneas de bancos', async () => {
  const cuentas = (await company().collection('chart_of_accounts').get()).docs.map((d) => ({ id: d.id, ...d.data() }) as any);
  const bancos = new Set(cuentas.filter((c) => c.type === 'ASSET' && String(c.name).toLowerCase().includes('banco')).map((c) => String(c.code || c.id)));
  const lineas = (await company().collection('journal_lines').get()).docs.map((d) => d.data());
  const esperado = lineas.filter((l) => bancos.has(String(l.accountCode || l.accountId))).reduce((s, l) => s + cents(l.debe) - cents(l.haber), 0);
  assert.ok(esperado !== 0);
  const r = await call('tesoreria/summary', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  assert.equal(cents(r.json.saldoBancos), esperado);
  assert.ok(r.json.cuentasPorCobrar.length > 0);
});

test('Centros de costo: cuenta las líneas de cada centro sin leer todos los asientos', async () => {
  const id = (await call('centros-costo', 'POST', { user: A.owner, body: { companyId: A.companyId, code: 'AMB', name: 'Matriz' } })).json.id;
  const asiento = await call('accounting/post-entry', 'POST', {
    user: A.owner,
    body: {
      companyId: A.companyId,
      date: '2026-11-05',
      description: 'Arriendo',
      reference: { module: 'manual', operationId: 'perf-1' },
      lines: [
        { accountId: '5300', accountCode: '5300', accountName: 'Arriendo del local', debe: 50, haber: 0, centroCostoId: id },
        { accountId: '1100', accountCode: '1100', accountName: 'Bancos', debe: 0, haber: 50 },
      ],
    },
  });
  assert.equal(asiento.status, 200, asiento.text);
  const r = await call('centros-costo', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.json.centers.find((c: any) => c.id === id).lines, 1);
  const borrar = await call('centros-costo', 'DELETE', { user: A.owner, body: { companyId: A.companyId, id } });
  assert.equal(borrar.status, 409, 'con movimientos no se borra');
});

test('H-24: el Resumen toma ingresos y gastos de sus cuentas, no del total de los asientos', async () => {
  const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
  const pedir = async () => (await call('dashboard/summary', 'GET', { user: A.owner, query: { companyId: A.companyId } })).json;
  const cuentas = (await company().collection('chart_of_accounts').get()).docs;
  const de = (tipo: string) => cuentas.find((d) => d.data().type === tipo)!.id;
  const asiento = async (id: string, lineas: [string, number, number][]) => {
    const total = lineas.reduce((s, l) => s + l[1], 0);
    await company().collection('journal_entries').doc(id).set({ date: hoy, status: 'POSTED', description: id, totals: { debe: total, haber: total } });
    for (const [accountId, debe, haber] of lineas) await company().collection('journal_lines').doc().set({ entryId: id, accountId, debe, haber });
  };
  const antes = await pedir();
  await asiento('h24-compra', [[de('ASSET'), 1440, 0], [de('LIABILITY'), 0, 1440]]);
  const conCompra = await pedir();
  assert.equal(conCompra.currentMonthIncome, antes.currentMonthIncome, 'comprar no es un ingreso');
  assert.equal(conCompra.currentMonthExpenses, antes.currentMonthExpenses);
  await asiento('h24-venta', [[de('ASSET'), 100, 0], [de('INCOME'), 0, 100]]);
  await asiento('h24-gasto', [[de('EXPENSE'), 30, 0], [de('ASSET'), 0, 30]]);
  const r = await pedir();
  assert.equal(cents(r.currentMonthIncome) - cents(antes.currentMonthIncome), 10000);
  assert.equal(cents(r.currentMonthExpenses) - cents(antes.currentMonthExpenses), 3000);
  assert.equal(cents(r.currentMonthBalance) - cents(antes.currentMonthBalance), 7000);
  assert.equal(cents(r.monthlyChart.at(-1).income), cents(r.currentMonthIncome));
});
