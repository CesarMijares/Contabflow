/** H-23: comprar un activo fijo. Asiento a su cuenta, alta en Activos fijos, 104 (casillero 501), sustento y anulación. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

let A: Tenant;
let compraId: string;
const FECHA = `${new Date().toISOString().slice(0, 8)}01`;
const company = () => adminDb.collection('companies').doc(A.companyId);
const comprar = (extra: Record<string, unknown> = {}) =>
  call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: PERFIL_A.proveedores[0].nombre, ruc: PERFIL_A.proveedores[0].ruc },
      fecha: FECHA,
      numeroDocumento: '001-001-000003320',
      formaPago: 'credito',
      tipoCompra: 'activo',
      assetAccountId: '12018',
      activo: { registrar: true, vidaUtilMeses: 36 },
      items: [{ nombre: 'Laptop de desarrollo', cantidad: 1, precioCompra: 1800, ivaPorcentaje: 15 }],
      ...extra,
    },
  });
const activosDe = async (id: string) => (await company().collection('activos_fijos').where('compraId', '==', id).get()).docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

before(async () => {
  A = await seedTenant(PERFIL_A);
  const chart = company().collection('chart_of_accounts');
  await chart.doc('12018').set({ code: '1.2.01.08', name: 'Equipo de computación', type: 'ASSET', acceptsEntries: true, isActive: true });
  await chart.doc('12099').set({ code: '1.2.01.99', name: '(-) Depreciación acumulada', type: 'ASSET', acceptsEntries: true, isActive: true });
});

test('rechaza cuentas que no son de activo fijo', async () => {
  for (const cuenta of ['', '12099', '5300', '1100', 'no-existe']) assert.equal((await comprar({ assetAccountId: cuenta })).status, 400, cuenta);
});

test('sin cuenta de gasto de depreciación avisa y no guarda nada', async () => {
  const antes = (await company().collection('compras').get()).size;
  const r = await comprar();
  assert.equal(r.status, 400);
  assert.match(r.json.error, /Gasto de depreciación/);
  assert.equal((await company().collection('compras').get()).size, antes);
  await company().collection('chart_of_accounts').doc('5400').set({ code: '5.2.02.07', name: 'Depreciación de activos fijos', type: 'EXPENSE', acceptsEntries: true, isActive: true });
});

test('asiento al activo, sin tocar inventario, y activo listo para depreciar', async () => {
  const productos = (await company().collection('productos').get()).size;
  const r = await comprar();
  assert.equal(r.status, 200, r.text);
  compraId = r.json.compraId;
  assert.equal(r.json.activosCreados, 1);
  const lineas = (await company().collection('journal_lines').where('entryId', '==', r.json.entryId).get()).docs.map((d) => d.data());
  assert.equal(lineas.find((l) => l.accountId === '12018')?.debe, 1800);
  assert.equal(lineas.reduce((s, l) => s + l.haber, 0), 2070);
  assert.equal((await company().collection('productos').get()).size, productos);
  const [activo] = await activosDe(compraId);
  assert.equal(activo.nombre, 'Laptop de desarrollo');
  assert.equal(activo.categoria, 'computo');
  assert.equal(activo.costo, 1800);
  assert.equal(activo.vidaUtilMeses, 36);
  assert.equal(activo.cuentaDepAcumId, '12099');
  assert.equal(activo.compraRef, '001-001-000003320');
});

test('Formulario 104: va al casillero 501, no al 500', async () => {
  const r = await call('tributos-sri/form104/generate', 'POST', { user: A.contador, body: { companyId: A.companyId, year: Number(FECHA.slice(0, 4)), month: Number(FECHA.slice(5, 7)) } });
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /"(cas)?501":\s*"?1800/);
});

test('la retención propone el sustento del tipo de compra (O-15)', async () => {
  const r = await call('retenciones', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(r.json.compras.find((c: any) => c.id === compraId).sustentoSugerido, '03');
});

test('anular: bloqueada con depreciación; sin ella, el activo deja de depreciarse', async () => {
  const anular = () => call('compras/[compraId]/void', 'POST', { user: A.contador, params: { compraId }, body: { companyId: A.companyId, reason: 'prueba' } });
  const [activo] = await activosDe(compraId);
  const corrida = company().collection('depreciaciones').doc('x');
  await corrida.set({ month: FECHA.slice(0, 7), entryId: 'e', status: 'POSTED', items: [{ assetId: activo.id, monto: 50 }] });
  assert.equal((await anular()).status, 400);
  await corrida.set({ status: 'REVERSED' }, { merge: true });
  const r = await anular();
  assert.equal(r.status, 200, r.text);
  assert.equal((await activosDe(compraId))[0].bajaDesde, FECHA.slice(0, 7));
});

test('se puede comprar sin agregarlo a Activos fijos', async () => {
  const r = await comprar({ numeroDocumento: '001-001-000003321', activo: { registrar: false } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(await activosDe(r.json.compraId), []);
});
