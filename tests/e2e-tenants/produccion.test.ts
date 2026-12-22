/** Producción (H-27): costo promedio, movimiento de inventario, cuentas y rechazo sin dejar nada a medias. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { postSaleCostSafely } from '@/lib/kardex-admin';
import { toInventoryQuantity } from '@/lib/production-units';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const HOY = hoyEcuador();
const company = () => adminDb.collection('companies').doc(A.companyId);
const prod = async (id: string) => (await company().collection('productos').doc(id).get()).data()!;
const contar = async (c: string) => (await company().collection(c).get()).size;
const lineasDe = async (entryId: string) =>
  (await company().collection('journal_lines').where('entryId', '==', entryId).get()).docs.map((d) => d.data()).map((l) => [String(l.accountCode), Number(l.debe), Number(l.haber)]);
const consumo = (harina = 6) => [
  { productId: 'harina', quantity: harina, unit: 'unidad', unitCost: 999, subtotal: 999 },
  { productId: 'huevos', quantity: 16, unit: 'unidad' },
  { productId: 'mantequilla', quantity: 12000, unit: 'gramos' },
  { productId: 'azucar', quantity: 1, unit: 'unidad' },
];
const crear = (extra: Record<string, unknown> = {}, user = A.contador) =>
  call('produccion/orders/create', 'POST', {
    user,
    body: { companyId: A.companyId, orderNumber: 'OP-00001', productionDate: HOY, finishedProductId: 'pan', quantityProduced: 6000, productionUnit: 'unidad', batchNumber: 'PAN-1', formula: 'x', ingredients: consumo(), ...extra },
  });

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const cuenta = (id: string, code: string, name: string) =>
    company().collection('chart_of_accounts').doc(id).set({ code, name, type: 'ASSET', nature: 'DEBIT', isActive: true, acceptsEntries: true, companyId: A.companyId });
  await cuenta('inv-mercaderias', '1.1.03.01', 'Inventario de mercaderías');
  await cuenta('inv-materia', '1.1.03.02', 'Inventario de materia prima');
  await cuenta('inv-terminados', '1.1.03.03', 'Inventario de productos terminados');
  await company().collection('config').doc('kardex').set({ activo: true, fechaCorte: HOY, cuentaInventarioId: 'inv-materia' });
  const p = (id: string, nombre: string, cantidad: number, valor: number, unidad = 'unidad', extra = {}) =>
    company().collection('productos').doc(id).set({
      nombre, codigo_principal: id.toUpperCase(), tipo: 'Producto', unidad_medida: unidad, cantidad, kardex_valor: valor,
      costo_promedio: cantidad ? Math.round((valor / cantidad) * 10000) / 10000 : 0, precio_unitario: 0, ...extra,
    });
  // Existencias de E4 al 04-dic del plan de pruebas.
  await p('harina', 'Harina de trigo saco 50 kg', 45, 1617.5);
  await p('huevos', 'Huevos cubeta de 30', 70, 265);
  await p('mantequilla', 'Mantequilla kg', 60, 358, 'kilogramos');
  await p('azucar', 'Azúcar saco 50 kg', 4, 160);
  await p('pan', 'Pan común (unidad)', 0, 0, 'unidad', { precio_unitario: 0.15 });
});

test('la lista da el costo promedio, no el precio de venta', async () => {
  const r = await call('produccion/orders/list', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  const de = (id: string) => r.json.products.find((x: any) => x.id === id);
  assert.equal(de('harina').costo, 35.9444);
  assert.equal(de('harina').cantidad, 45);
  assert.equal(de('pan').costo, 0);
});

test('sin existencia o con unidades incompatibles se rechaza y no cambia nada', async () => {
  const antes = [await contar('journal_entries'), await contar('production_orders'), await contar('kardex_movimientos')];
  const falta = await crear({ ingredients: consumo(46) });
  assert.equal(falta.status, 400);
  assert.match(falta.json.error, /No alcanza Harina.*46.*45/);
  assert.equal((await crear({ ingredients: [{ productId: 'harina', quantity: 1, unit: 'litros' }] })).status, 400);
  assert.equal((await crear({ ingredients: [{ productId: 'pan', quantity: 1, unit: 'unidad' }] })).status, 400);
  assert.equal((await crear({ productionDate: '2999-01-01' })).status, 400);
  assert.equal((await crear({}, B.owner)).status, 403);
  assert.deepEqual([await contar('journal_entries'), await contar('production_orders'), await contar('kardex_movimientos')], antes);
  assert.equal((await prod('huevos')).cantidad, 70);
});

test('orden 1 de E4: 387,84 de materia prima a productos terminados', async () => {
  const r = await crear();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.totalCost, 387.84);
  assert.deepEqual((await lineasDe(r.json.linkedJournalEntryId)).sort(), [['1.1.03.02', 0, 387.84], ['1.1.03.03', 387.84, 0]]);
  assert.deepEqual([(await prod('harina')).cantidad, (await prod('huevos')).cantidad, (await prod('mantequilla')).cantidad, (await prod('azucar')).cantidad], [39, 54, 48, 3]);
  const pan = await prod('pan');
  assert.deepEqual([pan.cantidad, pan.kardex_valor, pan.costo_promedio, pan.cuentaInventarioId], [6000, 387.84, 0.0646, 'inv-terminados']);
  const movs = (await company().collection('kardex_movimientos').get()).docs.map((d) => d.data());
  assert.equal(movs.filter((m) => m.tipo === 'produccion_consumo').length, 4);
  assert.equal(movs.filter((m) => m.tipo === 'produccion_ingreso').length, 1);
});

test('al vender lo producido, el costo sale de productos terminados', async () => {
  await company().collection('facturas').doc('venta-pan').set({ numero: '001-002-1', fechaEmision: HOY, kardexCosto: { pan: { cantidad: 1500, total: 96.9 }, harina: { cantidad: 1, total: 35.94 } } });
  const entryId = await postSaleCostSafely(A.companyId, 'venta-pan');
  const ls = await lineasDe(entryId!);
  assert.deepEqual(ls.filter((l) => l[2]).sort(), [['1.1.03.02', 0, 35.94], ['1.1.03.03', 0, 96.9]]);
  assert.equal(ls.reduce((s, l) => s + Number(l[1]), 0), 132.84);
});

test('conversión de unidades', () => {
  assert.equal(toInventoryQuantity(500, 'gramos', 'kilogramos'), 0.5);
  assert.equal(toInventoryQuantity(2, 'unidad', 'unidad'), 2);
  assert.equal(toInventoryQuantity(1, 'libras', 'gramos'), 453.59237);
  assert.equal(toInventoryQuantity(110, 'libras', 'kilogramos'), 49.895161);
  assert.equal(toInventoryQuantity(1, 'litros', 'kilogramos'), null);
});
