import assert from 'node:assert/strict';
import test from 'node:test';
import {
  agruparDeudores, claveTransaccion, decisionIdempotente, aplicarCambiosCarga, decisionStockRuta, errorFiadoSinUbicacion, saldoCargaMostrado, parseItems, restanteCarga, uuidValido, ventaMontos,
} from '../src/lib/ruta';
import { invoiceBalanceCents } from '../src/lib/invoice-status';

test('uuid de operación obligatorio y válido', () => {
  assert.equal(uuidValido('9f2c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b'), true);
  assert.equal(uuidValido(''), false);
  assert.equal(uuidValido('venta-123'), false);
});

test('idempotencia: el reintento devuelve el resultado original', () => {
  assert.deepEqual(decisionIdempotente(null), { duplicada: false, resultado: null });
  assert.deepEqual(
    decisionIdempotente({ resultado: { facturaId: 'f1', total: 2 } }),
    { duplicada: true, resultado: { facturaId: 'f1', total: 2 } },
  );
});

test('venta contado, fiada y parcial calculan pagado y saldo', () => {
  assert.deepEqual(ventaMontos(2, 'contado', 0), { pagado: 2, saldo: 0 });
  assert.deepEqual(ventaMontos(2, 'fiado', 2), { pagado: 0, saldo: 2 });
  assert.deepEqual(ventaMontos(2, 'parcial', 1), { pagado: 1, saldo: 1 });
  assert.ok('error' in ventaMontos(2, 'parcial', 2));
  assert.ok('error' in ventaMontos(2, 'parcial', 0));
  assert.ok('error' in ventaMontos(2, 'otro', 1));
});

test('items se agrupan por producto y validan cantidad', () => {
  const r = parseItems([
    { productoId: 'agua', cantidad: 1 }, { productoId: 'agua', cantidad: 2 },
    { productoId: 'dxn', cantidad: 1, precioUnitario: 0.75 },
  ]);
  assert.ok(Array.isArray(r));
  assert.deepEqual(r.map((i) => [i.productoId, i.cantidad]), [['agua', 3], ['dxn', 1]]);
  assert.ok('error' in parseItems([]));
  assert.ok('error' in parseItems([{ productoId: 'agua', cantidad: 0 }]));
});

test('clave de transacción normaliza banco y número para bloquear repetidos', () => {
  assert.equal(claveTransaccion('Banco Guayaquil', '884-120'), claveTransaccion('banco guayaquil', '884120'));
  assert.notEqual(claveTransaccion('Deuna', '884120'), claveTransaccion('Banco Guayaquil', '884120'));
  assert.equal(claveTransaccion('', ''), null);
});

test('deudores se agrupan por cliente sin contar saldos en cero', () => {
  const r = agruparDeudores([
    { facturaId: 'f1', clienteId: 'c1', clienteNombre: 'Ana', saldo: 1.5, origen: 'ruta' },
    { facturaId: 'f2', clienteId: 'c1', clienteNombre: 'Ana', saldo: 2, origen: 'factura' },
    { facturaId: 'f3', clienteId: 'c2', clienteNombre: 'Luis', saldo: 0, origen: 'ruta' },
  ]);
  assert.equal(r.length, 1);
  assert.equal(r[0].saldo, 3.5);
  assert.equal(r[0].facturas.length, 2);
});

test('el saldo de la factura descuenta cobros de ruta previos a la autorización', () => {
  assert.equal(invoiceBalanceCents({ total: 10, cobrosTotal: 2, cobrosRuta: 3 }), 500);
});

test('cierre: el efectivo esperado solo cuenta efectivo, no transferencias', async () => {
  const { efectivoEsperadoRuta } = await import('../src/lib/ruta');
  assert.equal(efectivoEsperadoRuta([
    { tipo: 'venta', detalle: { metodo: 'efectivo' }, resultado: { pagado: 1 } },
    { tipo: 'abono', detalle: { metodo: 'efectivo' }, resultado: { monto: 1 } },
    { tipo: 'abono', detalle: { metodo: 'transferencia' }, resultado: { monto: 1 } },
    { tipo: 'venta', detalle: { metodo: 'deuna' }, resultado: { pagado: 2 } },
    { tipo: 'gasto', detalle: { metodo: 'efectivo' }, monto: 0.5 },
    { tipo: 'abono', estado: 'error', detalle: { metodo: 'efectivo' }, resultado: { monto: 9 } },
  ]), 1.5);
});

test('CORS de la PWA: solo orígenes conocidos y solo rutas de ruta/entrada', async () => {
  const { esRutaCorsPwa, rutaCorsOriginPermitido } = await import('../src/lib/ruta-cors');
  assert.equal(rutaCorsOriginPermitido('https://ruta.iatalenthub.com', {}), 'https://ruta.iatalenthub.com');
  assert.equal(rutaCorsOriginPermitido('http://localhost:3001', {}), 'http://localhost:3001');
  assert.equal(rutaCorsOriginPermitido('https://ejemplo-malicioso.com', {}), null);
  assert.equal(rutaCorsOriginPermitido(null, {}), null);
  assert.equal(
    rutaCorsOriginPermitido('https://ruta-preview.vercel.app', { RUTA_CORS_ORIGINS: 'https://ruta-preview.vercel.app' }),
    'https://ruta-preview.vercel.app',
  );
  assert.equal(esRutaCorsPwa('/api/ruta/ventas'), true);
  assert.equal(esRutaCorsPwa('/api/security/sessions'), true);
  assert.equal(esRutaCorsPwa('/api/facturacion/emitir'), false);
});

test('fiado sin asociación/pasillo se rechaza; el número de local es opcional', () => {
  assert.match(errorFiadoSinUbicacion(5, null) ?? '', /asociación y pasillo/);
  assert.match(errorFiadoSinUbicacion(5, { asociacionId: '', pasilloId: 'mta-3-3', local: '118' }) ?? '', /ubicación/);
  assert.match(errorFiadoSinUbicacion(5, { asociacionId: 'mta-3', pasilloId: '', local: '118' }) ?? '', /ubicación/);
  // Hay locales sin número visible: sin número de local el fiado entra igual.
  assert.equal(errorFiadoSinUbicacion(5, { asociacionId: 'mta-3', pasilloId: 'mta-3-3', local: '' }), null);
  assert.equal(errorFiadoSinUbicacion(5, { asociacionId: 'mta-3', pasilloId: 'mta-3-3' }), null);
  assert.equal(errorFiadoSinUbicacion(5, { asociacionId: 'mta-3', pasilloId: 'mta-3-3', local: '118' }), null);
  assert.equal(errorFiadoSinUbicacion(0, null), null);
});

test('imagen de plato/QR: tipo real por bytes, tope de tamaño y foto mostrable', async () => {
  const { validarImagenRuta, fotoMostrable, MAX_IMAGEN_RUTA_BYTES } = await import('../src/lib/ruta-imagen');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
  assert.deepEqual(validarImagenRuta(dataUrl), { mime: 'image/png', bytes: png.length });
  assert.ok('error' in validarImagenRuta(dataUrl.replace('image/png', 'image/jpeg')));
  assert.ok('error' in validarImagenRuta('data:image/png;base64,AAAA'));
  const grande = Buffer.concat([png, Buffer.alloc(MAX_IMAGEN_RUTA_BYTES)]);
  assert.ok('error' in validarImagenRuta(`data:image/png;base64,${grande.toString('base64')}`));
  assert.equal(fotoMostrable(dataUrl), dataUrl);
  assert.equal(fotoMostrable('https://ruta.iatalenthub.com/platos/seco-pollo.jpg'),
    'https://ruta.iatalenthub.com/platos/seco-pollo.jpg');
  assert.equal(fotoMostrable('company-assets/otra-empresa/productos/x.jpg'), null);
  assert.equal(fotoMostrable(''), null);
});

test('venta de ruta: todas las lecturas de la transacción van antes que las escrituras', async () => {
  // Regresión 2026-12-27: la venta fiada a cliente nuevo «las mochilas»
  // escribía el cliente (y la transacción) y recién después reserveCounter
  // leía el contador; Firestore rechaza leer tras escribir y la venta
  // quedaba atascada en la cola con error genérico (ref. 13MHE6).
  const { readFileSync } = await import('node:fs');
  const fuente = readFileSync(new URL('../src/lib/ruta-admin.ts', import.meta.url), 'utf8');
  const venta = fuente.slice(fuente.indexOf('export async function rutaVenta'), fuente.indexOf('export async function rutaAbono'));
  const reserva = venta.indexOf('reserveCounter(tx, ref, INVOICE_DRAFT_COUNTER)');
  assert.ok(reserva > 0, 'la venta reserva el contador de factura');
  for (const escritura of ['tx.set(ref.collection(\'clientes\')', 'tx.update(ref.collection(\'clientes\')', 'tx.set(ref.collection(\'ruta_transacciones\')']) {
    const pos = venta.indexOf(escritura);
    assert.ok(pos > reserva, `${escritura} debe ir después de leer el contador`);
  }
  assert.equal(venta.match(/reserveCounter\(/g)?.length, 1, 'una sola reserva, en la fase de lecturas');
  assert.doesNotMatch(venta, /await tx\.get\(ref\.collection\('ruta_transacciones'\)/, 'la clave de transacción se lee en la fase de lecturas');
});

test('venta contra carga del día: cargado 12, vendido 0, venta 6 entra aunque inventario esté en 0', () => {
  const restante = restanteCarga({ cargado: 12, vendido: 0, consumo: 0, merma: 0, traspasoNeto: 0 });
  assert.equal(restante, 12);
  const d = decisionStockRuta({ stockInventario: 0, cargaRestante: restante, cantidad: 6 });
  assert.equal(d.alcanza, true);
  assert.equal(d.enCarga, true);
  assert.equal(d.descuentoInventario, 0);
  assert.equal(d.faltanteInventario, 6);
});

test('venta contra carga del día: cargado 6, venta 3 entra; el inventario descuenta solo lo que tiene', () => {
  const d = decisionStockRuta({ stockInventario: 2, cargaRestante: restanteCarga({ cargado: 6, vendido: 0, consumo: 0, merma: 0 }), cantidad: 3 });
  assert.equal(d.alcanza, true);
  assert.equal(d.descuentoInventario, 2);
  assert.equal(d.faltanteInventario, 1);
});

test('venta mayor que lo cargado se rechaza aunque sobre inventario', () => {
  const d = decisionStockRuta({ stockInventario: 50, cargaRestante: restanteCarga({ cargado: 12, vendido: 10, consumo: 0, merma: 0 }), cantidad: 6 });
  assert.equal(d.disponible, 2);
  assert.equal(d.alcanza, false);
});

test('sin carga manda el inventario como siempre (política M-23 intacta)', () => {
  assert.equal(decisionStockRuta({ stockInventario: 0, cargaRestante: null, cantidad: 1 }).alcanza, false);
  const d = decisionStockRuta({ stockInventario: 10, cargaRestante: null, cantidad: 6 });
  assert.deepEqual([d.alcanza, d.descuentoInventario, d.faltanteInventario], [true, 6, 0]);
  assert.equal(restanteCarga(null), null);
});

test('dos cargas del mismo producto el mismo día acumulan: 8 + 3 = 11, vendido 8, quedan 3', () => {
  let items = aplicarCambiosCarga({}, [{ productoId: 'te', nombre: 'TE ZHI TEA', campo: 'cargado', delta: 8 }]);
  items = aplicarCambiosCarga(items, [{ productoId: 'te', nombre: 'TE ZHI TEA', campo: 'vendido', delta: 8 }]);
  assert.equal(saldoCargaMostrado(items.te), 0);
  items = aplicarCambiosCarga(items, [{ productoId: 'te', nombre: 'TE ZHI TEA', campo: 'cargado', delta: 3 }]);
  assert.equal(items.te.cargado, 11);
  assert.equal(items.te.vendido, 8);
  assert.equal(saldoCargaMostrado(items.te), 3);
});

test('carga registrada después de vender sin carga previa reconcilia y el saldo nunca es negativo', () => {
  let items = aplicarCambiosCarga({}, [{ productoId: 'te', nombre: 'TE ZHI TEA', campo: 'vendido', delta: 8 }]);
  assert.equal(items.te.cargado, 0);
  assert.equal(saldoCargaMostrado(items.te), 0);
  items = aplicarCambiosCarga(items, [{ productoId: 'te', nombre: 'TE ZHI TEA', campo: 'cargado', delta: 3 }]);
  assert.equal(items.te.cargado, 11);
  assert.equal(saldoCargaMostrado(items.te), 3);
  const d = decisionStockRuta({ stockInventario: 0, cargaRestante: restanteCarga(items.te), cantidad: 3 });
  assert.equal(d.alcanza, true);
});
