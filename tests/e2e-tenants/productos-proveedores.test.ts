/** H-14 (comprar cualquier producto, varios proveedores) y campo Producto o Servicio de la ficha. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

let A: Tenant;
let P1 = '';
const company = () => adminDb.collection('companies').doc(A.companyId);
const leer = async (id: string) => (await company().collection('productos').doc(id).get()).data()!;
const guardar = (product: Record<string, unknown>, productId: string | null = null) =>
  call('inventario/products/upsert', 'POST', { user: A.contador, body: { companyId: A.companyId, productId, product } });
const base = async (o = {}) => {
  const d = await leer(A.ids.productos[0]);
  return { codigo_principal: 'NUEVO-1', nombre: 'Producto nuevo', categoria_id: d.categoria_id, tarifa_iva: '15', unidad_medida: 'unidad', cantidad: 0, precio_unitario: 5, ...o };
};
const comprar = (productId: string, proveedorId: string, cantidad = 10) =>
  call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId, fecha: '2026-12-01', numeroDocumento: `001-001-00000${1000 + Math.floor(Math.random() * 8999)}`, formaPago: 'credito',
      proveedor: { id: proveedorId, nombre: proveedorId === P1 ? A.proveedores[0].nombre : 'Segundo proveedor', ruc: '1790000000001' },
      items: [{ productId, codigo: 'X', nombre: 'Producto', unidad: 'unidad', cantidad, precioCompra: 2, precioVenta: 5, ivaPorcentaje: 15 }],
    },
  });

before(async () => {
  A = await seedTenant(PERFIL_A);
  P1 = A.ids.proveedores[0];
  await company().collection('proveedores').doc('prov-2').set({ nombre: 'Segundo proveedor', ruc: '1790000000001' });
});

test('comprar a un proveedor sin vínculo lo agrega y no quita al anterior', async () => {
  const creado = await guardar(await base({ proveedor_principal_id: P1 }));
  assert.equal(creado.status, 200, creado.text);
  const id = creado.json.productId;
  assert.deepEqual((await leer(id)).proveedor_ids, [P1]);
  const c = await comprar(id, 'prov-2');
  assert.equal(c.status, 200, c.text);
  const p = await leer(id);
  assert.deepEqual(p.proveedor_ids, [P1, 'prov-2']);
  assert.equal(p.proveedor_principal_id, P1);

  // Editar el principal conserva a los demás; quitar uno es explícito.
  const datos = await base({ cantidad: p.cantidad });
  assert.equal((await guardar({ ...datos, proveedor_principal_id: 'prov-2' }, id)).status, 200);
  assert.deepEqual([...(await leer(id)).proveedor_ids].sort(), [P1, 'prov-2'].sort());
  assert.equal((await guardar({ ...datos, proveedor_principal_id: 'prov-2', proveedores: ['prov-2'] }, id)).status, 200);
  assert.deepEqual((await leer(id)).proveedor_ids, ['prov-2']);

  // Con existencia no cambian la unidad base ni el tipo.
  assert.match((await guardar({ ...datos, unidad_medida: 'kilogramos' }, id)).json.error, /unidad base no se puede cambiar/);
  assert.match((await guardar({ ...datos, tipo: 'servicio' }, id)).json.error, /Tiene existencia/);
});

test('un servicio queda sin existencia y no se compra como mercadería', async () => {
  const r = await guardar(await base({ codigo_principal: 'SRV-1', nombre: 'Instalación', tipo: 'servicio', cantidad: 9 }));
  assert.equal(r.status, 200, r.text);
  const p = await leer(r.json.productId);
  assert.equal(p.tipo, 'servicio');
  assert.equal(p.cantidad, 0);
  const c = await comprar(r.json.productId, P1);
  assert.equal(c.status, 400);
  assert.match(c.json.error, /es un servicio/);
});

test('la lista devuelve tipo y stock mínimo; reimportar no borra proveedores', async () => {
  const r = await guardar(await base({ codigo_principal: 'MIN-1', stock_minimo: 7, proveedor_principal_id: P1 }));
  const lista = await call('inventario/list', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  const fila = lista.json.productos.find((p: any) => p.id === r.json.productId);
  assert.equal(fila.stock_minimo, 7);
  assert.equal(fila.tipo, 'producto');
  const categoria = (await leer(r.json.productId)).categoria_nombre;
  const imp = await call('inventario/import', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, items: [{ codigo_principal: 'MIN-1', nombre: 'Producto nuevo', categoria, categoria_nombre: categoria, tarifa_iva: '15', cantidad: 3, precio_unitario: 6 }] },
  });
  assert.equal(imp.status, 200, imp.text);
  const p = await leer(r.json.productId);
  assert.equal(p.precio_unitario, 6);
  assert.deepEqual(p.proveedor_ids, [P1]);
  assert.equal(p.stock_minimo, 7);
});
