/** Código de barras en la ficha (O-28): único por empresa, se conserva y llega a las pantallas. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let ficha: Record<string, unknown>;
let agua = '';
const EAN = '4006381333931';
const CAJA = '10012345000017';
const productos = (t = A) => adminDb.collection('companies').doc(t.companyId).collection('productos');
const guardar = (product: Record<string, unknown>, productId: string | null = null, t = A) =>
  call('inventario/products/upsert', 'POST', { user: t.contador, body: { companyId: t.companyId, productId, product } });
const base = async (t: Tenant) => {
  const cat = (await adminDb.collection('companies').doc(t.companyId).collection('product_categories').get()).docs[0];
  return { codigo_principal: 'JAM-500', nombre: 'Agua de jamaica', categoria_id: cat.id, tarifa_iva: '15', unidad_medida: 'unidad', precio_unitario: 1 };
};

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  ficha = await base(A);
});

test('guarda el código de la unidad y de la caja, y rechaza uno mal escrito', async () => {
  assert.equal((await guardar({ ...ficha, codigo_barras: '4006381333932' })).status, 400);
  const r = await guardar({ ...ficha, codigo_barras: EAN, presentaciones: [{ nombre: 'Caja de 12', factor: 12, precio: 10, codigo_barras: CAJA }] });
  assert.equal(r.status, 200, r.text);
  agua = r.json.productId;
  const d = (await productos().doc(agua).get()).data()!;
  assert.deepEqual([d.codigo_barras, d.presentaciones[0].codigo_barras, d.codigos_barras.length], [EAN, CAJA, 2]);
  assert.equal((await guardar({ ...ficha, codigo_barras: EAN, presentaciones: [{ nombre: 'Otra', factor: 6, precio: 5, codigo_barras: EAN }] }, agua)).status, 400);
});

test('no se repite en otro producto, ni como caja; otra empresa sí puede usarlo', async () => {
  for (const codigo of [EAN, `0${EAN}`, CAJA]) {
    const r = await guardar({ ...ficha, codigo_principal: 'OTRO', nombre: 'Otro', codigo_barras: codigo });
    assert.equal(r.status, 409, codigo);
    assert.match(r.json.error, /Agua de jamaica/);
  }
  assert.equal((await guardar({ ...(await base(B)), codigo_barras: EAN }, null, B)).status, 200);
});

test('editar sin enviar el código lo conserva; vacío lo quita', async () => {
  assert.equal((await guardar({ ...ficha, nombre: 'Agua de jamaica 500 ml' }, agua)).status, 200);
  assert.equal((await productos().doc(agua).get()).data()!.codigos_barras.length, 2);
  const pos = await call('facturacion-fisica/data', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  const p = pos.json.productos.find((x: any) => x.id === agua);
  assert.deepEqual([p.codigo_barras, p.presentaciones[0].codigo_barras], [EAN, CAJA]);
  assert.equal((await guardar({ ...ficha, codigo_barras: '' }, agua)).status, 200);
  assert.equal((await productos().doc(agua).get()).data()!.codigo_barras, null);
});

test('la importación avisa de códigos repetidos o mal escritos y no los guarda', async () => {
  const r = await call('inventario/import', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, items: [
      { codigo_principal: 'I1', nombre: 'Uno', codigo_barras: '5901234123457' },
      { codigo_principal: 'I2', nombre: 'Dos', codigo_barras: '5901234123457' },
      { codigo_principal: 'I3', nombre: 'Tres', codigo_barras: '5901234123450' },
      { codigo_principal: 'I4', nombre: 'Cuatro', codigo_barras: CAJA },
    ] },
  });
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.aviso, /^3 código/);
  const con = (await productos().where('codigo_barras', '==', '5901234123457').get()).docs;
  assert.deepEqual(con.map((d) => d.data().codigo_principal), ['I1']);
});
