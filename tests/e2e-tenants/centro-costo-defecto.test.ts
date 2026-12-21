/** Centro de costo por defecto (ítem 65): configuración, factura, nota de crédito, compra de gasto, anulación y reversos. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { postInvoiceAccounting } from '@/lib/invoice-authorized';
import { postCreditNoteAccounting } from '@/lib/credit-note-authorized';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let ven: string;
let adm: string;
let old: string;
const company = () => adminDb.collection('companies').doc(A.companyId);
const lineasDe = async (entryId: string) =>
  Object.fromEntries(
    (await company().collection('journal_lines').where('entryId', '==', entryId).get()).docs.map((d) => [d.data().accountCode, d.data().centroCostoId ?? null])
  );

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const crear = async (code: string, name: string) =>
    (await call('centros-costo', 'POST', { user: A.owner, body: { companyId: A.companyId, code, name } })).json.id as string;
  ven = await crear('VEN', 'Ventas');
  adm = await crear('ADM', 'Administración');
  old = await crear('OLD', 'Cerrado');
  await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, id: old, active: false } });
});

const compraGasto = (extra: Record<string, unknown> = {}) =>
  call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: 'Aceros del Pacífico Alfa', ruc: '0990011111001' },
      fecha: '2026-11-20',
      formaPago: 'credito',
      tipoCompra: 'gasto',
      expenseAccountId: '5300',
      items: [{ nombre: 'Arriendo de noviembre', cantidad: 1, precioCompra: 400, ivaPorcentaje: 15 }],
      ...extra,
    },
  });

test('guarda los centros por defecto; no acepta inactivos; otra empresa no los cambia', async () => {
  const r = await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, defaults: { sales: ven, purchases: adm } } });
  assert.equal(r.status, 200, r.text);
  const g = await call('centros-costo', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.deepEqual(g.json.defaults, { sales: ven, purchases: adm });
  const inactivo = await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, defaults: { sales: old, purchases: adm } } });
  assert.equal(inactivo.status, 400);
  const ajeno = await call('centros-costo', 'PATCH', { user: B.owner, body: { companyId: A.companyId, defaults: { sales: '', purchases: '' } } });
  assert.equal(ajeno.status, 403);
});

test('factura sin centro elegido: el asiento lleva el de ventas solo en la línea de ingresos', async () => {
  const ref = company().collection('facturas').doc('fac-cc-1');
  await ref.set({ numero: 'FAC-CC-1', clienteNombre: 'Cliente', fechaEmision: '2026-11-10', subtotal: 100, ivaTotal: 15, total: 115, items: [], stockReservado: true });
  const r = await postInvoiceAccounting(A.companyId, 'fac-cc-1');
  assert.equal(r.contabilizada, true, JSON.stringify(r));
  const porCuenta = await lineasDe(r.journalEntryId!);
  // 4100 «Ventas de mercadería»: el grupo 4000 «Ingresos» no recibe ventas (H-15).
  assert.equal(porCuenta['4100'], ven);
  assert.equal(Object.values(porCuenta).filter(Boolean).length, 1, 'cobrar e IVA sin centro');
  assert.equal((await ref.get()).data()!.centroCostoId, ven, 'la factura recuerda el centro usado');

  // "Sin centro" a propósito se respeta.
  await company().collection('facturas').doc('fac-cc-2').set({ numero: 'FAC-CC-2', fechaEmision: '2026-11-11', subtotal: 50, ivaTotal: 0, total: 50, items: [], stockReservado: true, centroCostoId: '' });
  const r2 = await postInvoiceAccounting(A.companyId, 'fac-cc-2');
  assert.equal((await lineasDe(r2.journalEntryId!))['4100'], null);
});

test('la nota de crédito resta del mismo centro de la factura que corrige', async () => {
  await company().collection('notasCredito').doc('nc-cc-1').set({ numero: 'NC-CC-1', facturaId: 'fac-cc-1', subtotal: 20, ivaTotal: 3, total: 23, items: [] });
  const r = await postCreditNoteAccounting(A.companyId, 'nc-cc-1');
  assert.equal(r.contabilizada, true, JSON.stringify(r));
  assert.equal((await lineasDe(String(r.journalEntryId)))['4100'], ven);
});

let compraId: string;
let compraEntry: string;

test('compra de gasto: va a la cuenta de gasto con el centro de compras y no toca productos', async () => {
  const productosAntes = (await company().collection('productos').get()).size;
  const r = await compraGasto();
  assert.equal(r.status, 200, r.text);
  compraId = r.json.compraId;
  compraEntry = r.json.entryId;
  const porCuenta = await lineasDe(compraEntry);
  assert.equal(porCuenta['5300'], adm);
  assert.equal(porCuenta['1300'], null);
  assert.equal((await company().collection('productos').get()).size, productosAntes, 'no crea productos');
  const compra = (await company().collection('compras').doc(compraId).get()).data()!;
  assert.equal(compra.tipoCompra, 'gasto');
  assert.equal(compra.total, 460);
});

test('compra de gasto: rechaza cuentas que no son de gasto y centros inactivos', async () => {
  assert.equal((await compraGasto({ expenseAccountId: '1100' })).status, 400);
  assert.equal((await compraGasto({ centroCostoId: old })).status, 400);
});

test('anular la compra y revertir un asiento devuelven el importe al mismo centro', async () => {
  const anular = await call('compras/[compraId]/void', 'POST', { user: A.owner, params: { compraId }, body: { companyId: A.companyId, reason: 'prueba' } });
  assert.equal(anular.status, 200, anular.text);
  const reverso = (await company().collection('journal_entries').where('reference.operationId', '==', compraId).get()).docs
    .map((d) => d.id)
    .find((id) => id !== compraEntry);
  assert.ok(reverso, 'existe el asiento de reverso');
  assert.equal((await lineasDe(reverso!))['5300'], adm);

  const manual = await call('accounting/post-entry', 'POST', {
    user: A.owner,
    body: {
      companyId: A.companyId,
      date: '2026-11-25',
      description: 'Arriendo sucursal',
      reference: { module: 'manual', operationId: `cc-${Date.now()}` },
      lines: [
        { accountId: '5300', accountCode: '5300', accountName: 'Arriendo del local', debe: 100, haber: 0, centroCostoId: adm },
        { accountId: '1100', accountCode: '1100', accountName: 'Bancos', debe: 0, haber: 100 },
      ],
    },
  });
  assert.equal(manual.status, 200, manual.text);
  const rev = await call('accounting/reverse-entry', 'POST', { user: A.owner, body: { companyId: A.companyId, entryId: manual.json.entryId } });
  assert.equal(rev.status, 200, rev.text);
  assert.equal((await lineasDe(rev.json.newEntryId))['5300'], adm);

  const informe = await call('reports/centros-costo', 'GET', { user: A.owner, query: { companyId: A.companyId, from: '2026-11-21', to: '2026-11-30' } });
  assert.equal(informe.status, 200, informe.text);
});

test('si la empresa exige centro, la compra de gasto "sin centro" se rechaza', async () => {
  await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, required: true } });
  const r = await compraGasto({ centroCostoId: '' });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /exige centro de costo/);
  const ok = await compraGasto();
  assert.equal(ok.status, 200, 'con el de por defecto pasa');
  await call('centros-costo', 'PATCH', { user: A.owner, body: { companyId: A.companyId, required: false } });
});
