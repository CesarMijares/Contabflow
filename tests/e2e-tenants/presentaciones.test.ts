/** H-05: comprar por saco y vender por saco o por kilo; el Kardex siempre en la unidad base. */
process.env.MFA_ENFORCE = 'false';
process.env.FIRMA_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString('base64');
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { setSriSendForTests } from '@/lib/sri';
import { setEmailTransportForTests } from '@/lib/email';
import { encryptSecret } from '@/lib/secret-box';
import { FIRESTORE_CERT_MARKER, encryptCertificate } from '@/lib/sri-certificate';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';
import { makeP12 } from '../p12-helper';

let A: Tenant;
let arroz = '';
let saco = '';
let ficha: Record<string, unknown> = {};
let facturaId = '';
let xmlFactura = '';
const hoy = hoyEcuador();
const company = () => adminDb.collection('companies').doc(A.companyId);
const leer = async (id = arroz) => (await company().collection('productos').doc(id).get()).data()!;
const post = (ruta: string, body: Record<string, unknown>, params?: Record<string, string>) =>
  call(ruta, 'POST', { user: A.contador, params, body: { companyId: A.companyId, ...body } });
const guardar = (product: Record<string, unknown>, productId: string | null = null) => post('inventario/products/upsert', { productId, product });
const comprar = (numeroDocumento: string, linea: Record<string, unknown>) =>
  post('compras/create', {
    fecha: hoy, numeroDocumento, formaPago: 'credito',
    proveedor: { id: A.ids.proveedores[0], nombre: 'Proveedor', ruc: '1790011111001' },
    items: [{ productId: arroz, codigo: 'ARR', nombre: 'Arroz extra', ivaPorcentaje: 0, ...linea }],
  });
const facturar = (items: Record<string, unknown>[]) =>
  post('facturacion/create', {
    cliente: { id: A.ids.clientes[0], nombre: A.clientes[0].nombre, ruc: A.clientes[0].ruc, email: A.clientes[0].email, direccion: 'Dir' },
    fechaEmision: hoy, formaPago: 'credito',
    items: items.map((i) => ({ productoId: arroz, codigo: 'ARR', descuento: 0, tarifaIva: 0, ...i })),
  });
const vender = (items: Record<string, unknown>[]) =>
  post('facturacion-fisica/create', {
    cliente: { id: '__consumidor_final__', nombre: 'Consumidor final' }, paymentMethod: 'efectivo', amountReceived: 100000,
    items: items.map((i) => ({ productId: arroz, codigo: 'ARR', nombre: 'Arroz extra', ivaPorcentaje: 0, ...i })),
  });

before(async () => {
  A = await seedTenant(PERFIL_A);
  const password = 'clave-prueba';
  await company().collection('config').doc('firma_certificado').set({ p12_cifrado: encryptCertificate(makeP12(password)) });
  await company().collection('config').doc('perfil_firma').set({
    ambiente: 'pruebas', certificado_pathname: FIRESTORE_CERT_MARKER, certificado_password: encryptSecret(password),
    direccion_matriz: 'Av. Principal 123', direccion_establecimiento: 'Av. Principal 123',
    codigo_establecimiento: '001', punto_emision: '002', secuencial_actual: 0,
  }, { merge: true });
  // La nota de venta POS solo la usa un negocio popular (H-26).
  await company().collection('config').doc('obligaciones').set({ negocio_popular: true }, { merge: true });
  setEmailTransportForTests(async () => ({ id: 're_x' }));
  setSriSendForTests((async (a: { signedXml: string; accessKey: string }) => {
    xmlFactura = a.signedXml;
    return {
      ok: true, estado: 'AUTORIZADO', mensajes: [], numeroAutorizacion: a.accessKey, fechaAutorizacion: '2026-12-04T10:00:00-05:00',
      xmlAutorizado: `<autorizacion><estado>AUTORIZADO</estado><comprobante><![CDATA[${a.signedXml}]]></comprobante></autorizacion>`, rawRecepcion: '',
    };
  }) as any);
  const activar = await post('inventario/kardex', { accion: 'activar', costos: {}, ajustarDiferencia: true });
  assert.equal(activar.status, 200, activar.text);
});
after(() => { setSriSendForTests(null); setEmailTransportForTests(null); });

test('la ficha guarda presentaciones y no deja cambiar lo que contiene una existente', async () => {
  const d = await leer(A.ids.productos[0]);
  ficha = { codigo_principal: 'ARR', nombre: 'Arroz extra', categoria_id: d.categoria_id, tarifa_iva: '0', unidad_medida: 'kilogramos', cantidad: 0, precio_unitario: 1.2 };
  const r = await guardar({ ...ficha, presentaciones: [{ id: '', nombre: 'Saco de 25 kg', factor: 25, precio: 27 }] });
  assert.equal(r.status, 200, r.text);
  arroz = r.json.productId;
  const [p] = (await leer()).presentaciones;
  saco = p.id;
  assert.ok(saco);
  const cambio = await guardar({ ...ficha, presentaciones: [{ ...p, factor: 50 }] }, arroz);
  assert.equal(cambio.status, 400);
  assert.match(cambio.json.error, /quítala y crea otra/);
  // Un cliente antiguo que no envía el campo no las borra.
  assert.equal((await guardar(ficha, arroz)).status, 200);
  assert.equal((await leer()).presentaciones.length, 1);
});

test('comprar 100 sacos a 22,50 entra como 2.500 kg a 0,90', async () => {
  const r = await comprar('001-001-000000901', { presentacionId: saco, factor: 999, cantidad: 100, precioCompra: 22.5, precioVenta: 28 });
  assert.equal(r.status, 200, r.text);
  const p = await leer();
  assert.equal(p.cantidad, 2500);
  assert.equal(p.kardex_valor, 2250);
  assert.equal(p.costo_promedio, 0.9);
  assert.equal(p.ultimo_precio_compra, 0.9);
  assert.equal(p.precio_unitario, 1.2, 'el precio por kilo no cambia');
  assert.equal(p.presentaciones[0].precio, 28, 'el del saco sí');
});

test('una presentación que no existe se rechaza en compra, factura y POS', async () => {
  assert.equal((await comprar('001-001-000000902', { presentacionId: 'otra', cantidad: 1, precioCompra: 1, precioVenta: 1 })).status, 400);
  assert.equal((await facturar([{ presentacionId: 'otra', descripcion: 'Arroz', cantidad: 1, precioUnitario: 1 }])).status, 400);
  assert.equal((await vender([{ presentacionId: 'otra', cantidad: 1, precioUnitario: 1 }])).status, 400);
  assert.equal((await leer()).cantidad, 2500);
});

test('anular una compra por saco saca los kilos que entraron', async () => {
  const r = await comprar('001-001-000000903', { presentacionId: saco, cantidad: 10, precioCompra: 25, precioVenta: 28 });
  assert.equal(r.status, 200, r.text);
  assert.equal((await leer()).cantidad, 2750);
  const compraId = r.json.compraId ?? r.json.id;
  const v = await post('compras/[compraId]/void', { reason: 'Error de digitación' }, { compraId });
  assert.equal(v.status, 200, v.text);
  const p = await leer();
  assert.equal(p.cantidad, 2500);
  assert.equal(p.kardex_valor, 2250);
  assert.equal(p.ultimo_precio_compra, 0.9, 'vuelve al costo de la compra vigente, no al de la anulada (H-19)');
});

test('facturar 3 sacos y 5 kilos baja 80 kg; la factura dice sacos', async () => {
  const r = await facturar([
    { presentacionId: saco, descripcion: 'Arroz extra, saco de 25 kg', cantidad: 3, precioUnitario: 28 },
    { presentacionId: '', descripcion: 'Arroz extra', cantidad: 5, precioUnitario: 1.2 },
  ]);
  assert.equal(r.status, 200, r.text);
  facturaId = String(r.json.invoiceId);
  const e = await post('facturacion/[invoiceId]/emitir', {}, { invoiceId: facturaId });
  assert.equal(e.status, 200, e.text);
  const f = (await company().collection('facturas').doc(facturaId).get()).data()!;
  assert.deepEqual(f.kardexCosto[arroz], { cantidad: 80, total: 72 });
  assert.equal(f.total, 90);
  assert.match(xmlFactura, /<descripcion>Arroz extra, saco de 25 kg<\/descripcion>/);
  assert.match(xmlFactura, /<cantidad>3\.0+<\/cantidad>/);
  assert.equal((await leer()).cantidad, 2420);
});

test('POS: un saco y dos kilos bajan 27 kg; no se vende más de lo que hay', async () => {
  const r = await vender([{ presentacionId: saco, cantidad: 1, precioUnitario: 28 }, { cantidad: 2, precioUnitario: 1.2 }]);
  assert.equal(r.status, 200, r.text);
  assert.equal((await leer()).cantidad, 2393);
  const mucho = await vender([{ presentacionId: saco, cantidad: 95, precioUnitario: 28 }, { cantidad: 20, precioUnitario: 1.2 }]);
  assert.notEqual(mucho.status, 200, '95 × 25 + 20 = 2.395 kg');
  assert.equal((await leer()).cantidad, 2393);
});

test('devolver 1 saco regresa 25 kg, aunque la presentación ya no esté en la ficha', async () => {
  const sinDecir = await post('notas-credito/create', {
    facturaId, motivo: 'devolucion', concepto: 'Devolución', fecha: hoy,
    items: [{ productoId: arroz, codigo: 'ARR', descripcion: 'Arroz extra', cantidad: 1, precioUnitario: 28, descuento: 0, tarifaIva: 0 }],
  });
  assert.equal(sinDecir.status, 400, 'se vendió de dos formas: hay que decir cuál');
  assert.equal((await guardar({ ...ficha, presentaciones: [] }, arroz)).status, 200);
  const nota = (cantidad: number) => post('notas-credito/create', {
    facturaId, motivo: 'devolucion', concepto: 'Devolución de sacos', fecha: hoy,
    items: [{ productoId: arroz, presentacionId: saco, codigo: 'ARR', descripcion: 'Arroz extra, saco de 25 kg', cantidad, precioUnitario: 10, descuento: 0, tarifaIva: 0 }],
  });
  assert.equal((await nota(4)).status, 400, 'más kilos de los vendidos');
  const c = await nota(1);
  assert.equal(c.status, 200, c.text);
  const notaId = String(c.json.notaId);
  const e = await post('notas-credito/[notaId]/emitir', {}, { notaId });
  assert.equal(e.status, 200, e.text);
  const p = await leer();
  assert.equal(p.cantidad, 2418);
  assert.equal(p.kardex_valor, 2176.2);
  const val = await call('inventario/kardex', 'GET', { user: A.contador, query: { companyId: A.companyId, vista: 'valuacion' } });
  assert.equal(val.json.cuadre.cuadra, true, JSON.stringify(val.json.cuadre));
});
