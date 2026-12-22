/**
 * Comprobantes recibidos (ítem 45) por las rutas reales, con el SRI simulado: bandeja, estados,
 * XML subido, duplicados, importación como mercadería y como gasto, bloqueos y aislamiento.
 */
process.env.MFA_ENFORCE = 'false';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { setReceivedFetchForTests } from '@/lib/received-docs-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { accessKey, invoiceXml } from '../received-fixture';

let A: Tenant;
let B: Tenant;
const company = () => adminDb.collection('companies').doc(A.companyId);
const RUC_A = PERFIL_A.ruc;
const sri = new Map<string, string | null>();
const k: Record<string, string> = {};
let consultas = 0;

const procesar = (body: Record<string, unknown>, user = A.owner) => call('compras/recibidos', 'POST', { user, body: { companyId: A.companyId, ...body } });
const bandeja = () => call('compras/recibidos', 'GET', { user: A.owner, query: { companyId: A.companyId } });
const importar = (body: Record<string, unknown>) => call('compras/recibidos/importar', 'POST', { user: A.contador, body: { companyId: A.companyId, ...body } });
const estado = (items: any[], clave: string) => items.find((i) => i.claveAcceso === clave)?.estado;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const provA = PERFIL_A.proveedores[0].ruc;
  const mercaderia = invoiceXml({
    ruc: provA,
    razonSocial: 'ACEROS DEL PACIFICO ALFA S.A.',
    comprador: RUC_A,
    fecha: '2026-11-05',
    secuencial: 45871,
    lines: [
      { codigo: PERFIL_A.producto.codigo, descripcion: 'Varilla 12mm', cantidad: 50, precio: 8.2, tarifa: 15 },
      { codigo: 'NUEVO-01', descripcion: 'Alambre de amarre rollo', cantidad: 3, precio: 15, tarifa: 15 },
    ],
  });
  const gasto = invoiceXml({ ruc: '1768152560001', razonSocial: 'CNT EP', comprador: RUC_A, fecha: '2026-11-07', secuencial: 12345678, lines: [{ codigo: 'INT', descripcion: 'Internet fibra', cantidad: 1, precio: 45, tarifa: 15 }] });
  const propina = invoiceXml({ ruc: '0991250987001', razonSocial: 'GASOLINERA', comprador: RUC_A, fecha: '2026-11-18', secuencial: 777111, propina: 2, lines: [{ codigo: 'D', descripcion: 'Diésel', cantidad: 10, precio: 3.85, tarifa: 15 }] });
  const otro = invoiceXml({ ruc: '1790041220001', razonSocial: 'KYWI', comprador: '1790099999001', fecha: '2026-11-14', secuencial: 398812, lines: [{ codigo: 'K', descripcion: 'Taladro', cantidad: 1, precio: 100, tarifa: 15 }] });
  const duplicada = invoiceXml({ ruc: provA, razonSocial: 'ACEROS', comprador: RUC_A, fecha: '2026-11-21', secuencial: 9001, lines: [{ codigo: 'X', descripcion: 'Varios', cantidad: 1, precio: 10, tarifa: 15 }] });
  const archivo = invoiceXml({ ruc: '1712345678001', razonSocial: 'MARIA PEREZ CEVALLOS', comprador: RUC_A, fecha: '2026-11-12', secuencial: 231, lines: [{ codigo: 'H', descripcion: 'Honorarios contables', cantidad: 1, precio: 350, tarifa: 15 }] });
  Object.assign(k, { mercaderia: mercaderia.clave, gasto: gasto.clave, propina: propina.clave, otro: otro.clave, duplicada: duplicada.clave, archivo: archivo.clave });
  k.nc = accessKey({ fecha: '2026-11-10', tipo: '04', ruc: provA, secuencial: 5 });
  k.error = accessKey({ fecha: '2026-11-20', ruc: '1790016919001', secuencial: 1 });
  for (const f of [mercaderia, gasto, propina, otro, duplicada]) sri.set(f.clave, f.xml);
  sri.set(k.error, null);
  (globalThis as any).__xmlArchivo = archivo.xml;
  setReceivedFetchForTests(async (clave) => {
    consultas += 1;
    const xml = sri.get(clave) ?? null;
    return { xml, estado: xml ? 'AUTORIZADO' : 'PENDIENTE' };
  });
  // La factura «duplicada» ya está registrada a mano en Compras con el mismo número.
  const c = await call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: A.proveedores[0].nombre, ruc: provA },
      fecha: '2026-11-21',
      numeroDocumento: '001-001-000009001',
      formaPago: 'credito',
      items: [{ productId: A.ids.productos[0], nombre: A.producto.nombre, codigo: A.producto.codigo, cantidad: 1, precioCompra: 10, precioVenta: A.producto.precio, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(c.status, 200, c.text);
});

after(() => setReceivedFetchForTests(null));

test('procesar: claves del reporte y XML subido quedan con su estado', async () => {
  const reporte = Object.values(k).filter((c) => c !== k.archivo);
  const r = await procesar({ claves: reporte, xmls: [(globalThis as any).__xmlArchivo] });
  assert.equal(r.status, 200, r.text);
  const items = r.json.results;
  assert.equal(estado(items, k.mercaderia), 'nuevo');
  assert.equal(estado(items, k.gasto), 'nuevo');
  assert.equal(estado(items, k.propina), 'revisar');
  assert.equal(estado(items, k.otro), 'otro_ruc');
  assert.equal(estado(items, k.duplicada), 'registrada');
  assert.equal(estado(items, k.nc), 'no_soportado');
  assert.equal(estado(items, k.error), 'error');
  assert.equal(estado(items, k.archivo), 'nuevo');
  assert.equal(items.find((i: any) => i.claveAcceso === k.archivo).origen, 'archivo');
  // La nota de crédito y el XML subido no se piden al SRI.
  assert.equal(consultas, 6);
  const b = await bandeja();
  assert.equal(b.status, 200, b.text);
  assert.ok(b.json.items.every((i: any) => i.xml === undefined));
  assert.equal(b.json.items.find((i: any) => i.claveAcceso === k.mercaderia).proveedorExistente.id, A.ids.proveedores[0]);
  assert.equal((await procesar({ claves: Array(26).fill(k.gasto) })).status, 400);
});

test('importar como mercadería: producto por código sin tocar su precio de venta y producto nuevo', async () => {
  const prod = company().collection('productos').doc(A.ids.productos[0]);
  const antes = (await prod.get()).data()!;
  const r = await importar({ claveAcceso: k.mercaderia, tipoCompra: 'mercaderia' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.proveedorCreado, false);
  assert.equal(r.json.diferencia, 0);
  const compra = (await company().collection('compras').doc(r.json.compraId).get()).data()!;
  assert.equal(compra.claveAcceso, k.mercaderia);
  assert.equal(compra.numeroDocumento, '001-001-000045871');
  assert.equal(compra.total, Math.round((50 * 8.2 + 45) * 1.15 * 100) / 100);
  const despues = (await prod.get()).data()!;
  assert.equal(Number(despues.cantidad), Number(antes.cantidad) + 50);
  assert.equal(despues.precio_unitario, antes.precio_unitario);
  const nuevo = (await company().collection('productos').where('codigo_principal', '==', 'NUEVO-01').get()).docs[0];
  assert.ok(nuevo, 'se creó el producto nuevo');
  assert.equal((await importar({ claveAcceso: k.mercaderia, tipoCompra: 'mercaderia' })).status, 409);
  // Volver a procesar no degrada lo importado.
  const re = await procesar({ claves: [k.mercaderia] });
  assert.equal(re.json.results[0].estado, 'importado');
});

test('importar como gasto: crea el proveedor y recuerda el tipo por proveedor', async () => {
  const r = await importar({ claveAcceso: k.gasto, tipoCompra: 'gasto', expenseAccountId: '5300' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.proveedorCreado, true);
  const compra = (await company().collection('compras').doc(r.json.compraId).get()).data()!;
  assert.equal(compra.tipoCompra, 'gasto');
  assert.equal(compra.total, 51.75);
  assert.equal(compra.saldoPendiente, 51.75);
  const prov = (await company().collection('proveedores').where('ruc', '==', '1768152560001').get()).docs[0].data();
  assert.equal(prov.nombre, 'CNT EP');
  const b = await bandeja();
  assert.equal(b.json.preferencias['1768152560001'].tipoCompra, 'gasto');
  assert.equal(b.json.preferencias['1768152560001'].expenseAccountId, '5300');
});

test('bloqueos: «revisar» no se importa; un error de compra libera el comprobante', async () => {
  const rev = await importar({ claveAcceso: k.propina, tipoCompra: 'gasto', expenseAccountId: '5300' });
  assert.equal(rev.status, 409);
  assert.match(rev.json.error, /a mano/);
  const mala = await importar({ claveAcceso: k.archivo, tipoCompra: 'gasto', expenseAccountId: 'no-existe' });
  assert.equal(mala.status, 400);
  assert.equal((await company().collection('comprobantes_recibidos').doc(k.archivo).get()).data()!.estado, 'nuevo');
});

test('ignorar y restaurar', async () => {
  const ign = await call('compras/recibidos', 'PATCH', { user: A.owner, body: { companyId: A.companyId, claveAcceso: k.otro, ignorar: true } });
  assert.equal(ign.status, 200, ign.text);
  assert.equal(estado((await bandeja()).json.items, k.otro), 'ignorado');
  await call('compras/recibidos', 'PATCH', { user: A.owner, body: { companyId: A.companyId, claveAcceso: k.otro, ignorar: false } });
  assert.equal(estado((await bandeja()).json.items, k.otro), 'otro_ruc');
});

test('aislamiento: otra empresa no ve ni importa', async () => {
  assert.equal((await procesar({ claves: [k.gasto] }, B.owner)).status, 403);
  const r = await call('compras/recibidos/importar', 'POST', { user: B.owner, body: { companyId: A.companyId, claveAcceso: k.archivo, tipoCompra: 'gasto', expenseAccountId: '5300' } });
  assert.equal(r.status, 403);
});

test('H-22: la retención de una compra importada propone la autorización del XML', async () => {
  const doc = (await company().collection('compras').where('claveAcceso', '==', k.gasto).get()).docs[0];
  assert.match(String(doc.data().autorizacionProveedor), /^\d{10}$|^\d{37}$|^\d{49}$/);
  await doc.ref.set({ fecha: new Date().toISOString().slice(0, 10) }, { merge: true });
  const pedir = async () =>
    (await call('retenciones', 'GET', { user: A.contador, query: { companyId: A.companyId } })).json.compras.find((c: any) => c.id === doc.id)?.autorizacionProveedor;
  assert.equal(await pedir(), doc.data().autorizacionProveedor);
  // Las importadas antes del arreglo solo guardaron la clave de acceso.
  await doc.ref.set({ autorizacionProveedor: '', numeroAutorizacion: '' }, { merge: true });
  assert.equal(await pedir(), k.gasto);
});

test('H-23: importar como activo fijo va a su cuenta, crea el activo y no cambia la preferencia del proveedor', async () => {
  const chart = company().collection('chart_of_accounts');
  await chart.doc('12018').set({ code: '1.2.01.08', name: 'Equipo de computación', type: 'ASSET', acceptsEntries: true, isActive: true });
  await chart.doc('12099').set({ code: '1.2.01.99', name: '(-) Depreciación acumulada', type: 'ASSET', acceptsEntries: true, isActive: true });
  await chart.doc('5400').set({ code: '5.2.02.07', name: 'Depreciación de activos fijos', type: 'EXPENSE', acceptsEntries: true, isActive: true });
  const { clave, xml } = invoiceXml({ ruc: '1768152560001', razonSocial: 'CNT EP', comprador: RUC_A, fecha: '2026-11-09', secuencial: 991, lines: [{ codigo: 'L', descripcion: 'Laptop', cantidad: 1, precio: 1800, tarifa: 15 }] });
  await procesar({ xmls: [xml] });
  const antes = await bandeja();
  assert.ok(antes.json.cuentasActivo.some((c: any) => c.id === '12018' && c.vidaAnios === 3));
  assert.ok(!antes.json.cuentasActivo.some((c: any) => c.id === '12099'));
  const r = await importar({ claveAcceso: clave, tipoCompra: 'activo', assetAccountId: '12018', vidaUtilMeses: 36 });
  assert.equal(r.status, 200, r.text);
  assert.equal((await company().collection('activos_fijos').where('compraId', '==', r.json.compraId).get()).size, 1);
  assert.equal((await bandeja()).json.preferencias['1768152560001'].tipoCompra, 'gasto');
});
