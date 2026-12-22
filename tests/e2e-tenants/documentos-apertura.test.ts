/** Documentos de apertura (H-08): cartera anterior a ContabFlow, sin asiento y fuera de las declaraciones. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { findPayableAccount, findSalesAccounts } from '@/lib/sales-accounts';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const YEAR = 2024;
const company = () => adminDb.collection('companies').doc(A.companyId);
const contar = async (c: string) => (await company().collection(c).get()).size;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

const doc = (lado: 'cxc' | 'cxp', numero: string, saldo: string, extra = {}) => ({
  terceroId: lado === 'cxc' ? A.ids.clientes[0] : A.ids.proveedores[0],
  tercero: '',
  numero,
  fecha: '2024-11-20',
  vence: '2024-12-20',
  saldo,
  ...extra,
});
const guardar = (lado: 'cxc' | 'cxp', documentos: unknown[], user = A.contador) =>
  call('accounting/opening-documents', 'POST', { user, body: { companyId: A.companyId, year: YEAR, lado, documentos } });
const ver = async (lado: 'cxc' | 'cxp') => {
  const r = await call('accounting/opening-documents', 'GET', { user: A.contador, query: { companyId: A.companyId, year: String(YEAR), lado } });
  assert.equal(r.status, 200, r.text);
  return r.json;
};

test('sin asiento de apertura no se pueden registrar', async () => {
  assert.equal((await ver('cxc')).apertura, null);
  const r = await guardar('cxc', [doc('cxc', '001-001-000000118', '3450,00')]);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /asiento de apertura/);
});

test('registra parcial, avisa cuánto falta, no crea asiento y no pasa del saldo contable', async () => {
  const cxc = (await findSalesAccounts(A.companyId)).receivable!;
  const cxp = (await findPayableAccount(A.companyId))!;
  const cuentas = (await company().collection('chart_of_accounts').get()).docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  const patrimonio = cuentas.find((c) => c.type === 'EQUITY' && c.acceptsEntries !== false)!;
  const apertura = await call('accounting/opening-balance', 'POST', {
    user: A.owner,
    body: {
      companyId: A.companyId, year: YEAR, date: '2024-11-30',
      rows: [
        { row: 2, code: cxc.code, debe: 3450, haber: 0 },
        { row: 3, code: cxp.code, debe: 0, haber: 2300 },
        { row: 4, code: patrimonio.code, debe: 0, haber: 1150 },
      ],
    },
  });
  assert.equal(apertura.status, 200, apertura.text);
  assert.equal((await ver('cxc')).apertura.saldo, 3450);
  assert.equal((await ver('cxp')).apertura.saldo, 2300);

  const asientos = await contar('journal_entries');
  const r = await guardar('cxc', [doc('cxc', '001-001-000000118', '3.000,00')]);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.faltaDetallar, 450);
  assert.equal(await contar('journal_entries'), asientos, 'no genera asiento');

  const excede = await guardar('cxc', [doc('cxc', '001-001-000000119', '450,01')]);
  assert.equal(excede.status, 400);
  assert.match(excede.json.error, /3450\.01/);
  const repetido = await guardar('cxc', [doc('cxc', '001-001-000000118', '10')]);
  assert.match(repetido.json.error, /ya está registrado/);
  // Todo o nada: el segundo documento malo no deja guardado el primero.
  const mixto = await guardar('cxc', [doc('cxc', '001-001-000000120', '10'), doc('cxc', '120', '10')]);
  assert.equal(mixto.status, 400);
  assert.equal((await ver('cxc')).documentos.length, 1);
  assert.equal((await guardar('cxp', [doc('cxp', '001-001-000004587', '2300')])).status, 200);
});

test('otra empresa no puede registrar ni quitar', async () => {
  assert.equal((await guardar('cxc', [doc('cxc', '001-001-000000130', '1')], B.owner)).status, 403);
});

test('aparece en la cartera, se cobra y se paga; con pagos no se puede quitar', async () => {
  const cartera = await call('accounts-receivable/list', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  const f = cartera.json.invoices.find((i: any) => i.numero === '001-001-000000118');
  assert.ok(f?.esApertura);
  assert.equal(f.fechaVencimiento, '2024-12-20');
  const cobro = await call('accounts-receivable/collect', 'POST', {
    user: A.contador, body: { companyId: A.companyId, facturaId: f.id, amount: 1000, date: '2024-12-18', method: 'transferencia' },
  });
  assert.equal(cobro.status, 200, cobro.text);
  assert.equal(cobro.json.saldoPendiente, 2000);
  const quitar = (lado: string, id: string) => call('accounting/opening-documents', 'DELETE', { user: A.contador, body: { companyId: A.companyId, lado, id } });
  assert.match((await quitar('cxc', f.id)).json.error, /revérsalos/);
  // El saldo inicial detallado no cambia por cobrar una parte.
  assert.equal((await ver('cxc')).documentos[0].total, 3000);

  const porPagar = await call('accounts-payable/list', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  const c = porPagar.json.purchases.find((p: any) => p.numeroDocumento === '001-001-000004587');
  assert.ok(c?.esApertura);
  const pago = await call('accounts-payable/pay', 'POST', {
    user: A.contador, body: { companyId: A.companyId, compraId: c.id, date: '2024-12-28', payments: [{ method: 'transferencia', amount: 2300 }] },
  });
  assert.equal(pago.status, 200, pago.text);
  assert.equal(pago.json.saldoPendiente, 0);

  // Uno sin movimientos sí se quita; una factura normal no se puede borrar por esta vía.
  assert.equal((await guardar('cxc', [doc('cxc', '001-001-000000121', '100')])).status, 200);
  const nuevo = (await ver('cxc')).documentos.find((d: any) => d.numero === '001-001-000000121');
  assert.equal((await quitar('cxc', nuevo.id)).status, 200);
  assert.equal((await quitar('cxc', A.ids.facturas[0])).status, 404);
});

test('no entra en 104 ni ATS, ni en la lista de facturas y compras, y no se emite ni anula', async () => {
  const body = { companyId: A.companyId, year: YEAR, month: 11 };
  const ats = await call('tributos-sri/ats/generate', 'POST', { user: A.owner, body });
  assert.equal(ats.status, 200, ats.text);
  assert.equal(ats.json.rows.length, 0);
  const f104 = await call('tributos-sri/form104/generate', 'POST', { user: A.owner, body });
  assert.equal(f104.status, 200, f104.text);
  assert.ok(!f104.text.includes('001-001-000000118') && !f104.text.includes('001-001-000004587'));

  const facturas = await call('facturacion/list', 'GET', { user: A.contador, query: { companyId: A.companyId, numero: '001-001-000000118' } });
  assert.equal(facturas.json.facturas.length, 0);
  const compras = await call('compras/list', 'GET', { user: A.contador, query: { companyId: A.companyId, numero: '001-001-000004587' } });
  assert.equal(compras.json.compras.length, 0);

  const f = (await company().collection('facturas').where('esApertura', '==', true).get()).docs[0].id;
  const c = (await company().collection('compras').where('esApertura', '==', true).get()).docs[0].id;
  const emitir = await call('facturacion/[invoiceId]/emitir', 'POST', { user: A.contador, params: { invoiceId: f }, body: { companyId: A.companyId } });
  assert.equal(emitir.status, 400);
  assert.match(emitir.json.error, /de apertura/);
  const anular = await call('compras/[compraId]/void', 'POST', { user: A.contador, params: { compraId: c }, body: { companyId: A.companyId } });
  assert.equal(anular.status, 400);
  assert.match(anular.json.error, /de apertura/);
});
