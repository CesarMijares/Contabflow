import assert from 'node:assert/strict';
import test from 'node:test';
import {
  agruparDeudores, claveTransaccion, decisionAnulacionVenta, decisionIdempotente, detalleItemsFactura, efectivoEsperadoRuta, aplicarCambiosCarga, decisionStockRuta, elegirCargaRuta, existenciaTrasCargaRuta, fechaAnteriorRuta, mensajeStockInsuficienteRuta, errorFiadoSinUbicacion, RUTA_TIPOS, saldoCargaMostrado, parseItems, restanteCarga, uuidValido, ventaMontos,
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

// ---- Reverso seguro de venta de ruta («Deshacer» ya sincronizado) ----

const opVentaAnulable = () => ({
  tipo: 'venta', estado: 'registrada', uid: 'johanna', fecha: '2026-12-27',
  detalle: { metodo: 'efectivo', clienteId: 'c1' },
  resultado: { facturaId: 'f1', numero: 'BOR-1', total: 3, pagado: 1, saldo: 2 },
});
const facturaAnulable = () => ({
  canal: 'ruta', estado: 'Borrador', estadoSRI: 'No enviado',
  saldoRuta: 2, cobrosRuta: 1, total: 3,
});
const decisionBase = (extra: Record<string, any> = {}) => decisionAnulacionVenta({
  operacion: opVentaAnulable(), factura: facturaAnulable(),
  tieneCuentaPorCobrar: false, actorUid: 'johanna', actorRole: 'contador',
  ...extra,
});

test('anulación: venta de ruta en borrador sin abonos es anulable por quien vendió', () => {
  assert.deepEqual(decisionBase(), { anulable: true });
  // Fiado puro (pagado 0, cobrosRuta 0) y contado puro también.
  assert.equal(decisionBase({
    operacion: { ...opVentaAnulable(), resultado: { facturaId: 'f1', total: 3, pagado: 0, saldo: 3 } },
    factura: { ...facturaAnulable(), saldoRuta: 3, cobrosRuta: 0 },
  }).anulable, true);
  assert.equal(decisionBase({
    operacion: { ...opVentaAnulable(), resultado: { facturaId: 'f1', total: 3, pagado: 3, saldo: 0 } },
    factura: { ...facturaAnulable(), saldoRuta: 0, cobrosRuta: 3 },
  }).anulable, true);
});

test('anulación: owner/admin puede deshacer la venta de otra persona; otro rol no', () => {
  assert.equal(decisionBase({ actorUid: 'cesar', actorRole: 'owner' }).anulable, true);
  assert.equal(decisionBase({ actorUid: 'cesar', actorRole: 'admin' }).anulable, true);
  const d = decisionBase({ actorUid: 'otra', actorRole: 'accountant' });
  assert.equal(d.anulable, false);
  if (!d.anulable) { assert.equal(d.codigo, 'SIN_PERMISO'); assert.equal(d.status, 403); }
});

test('anulación: venta no encontrada o que no es venta', () => {
  const noExiste = decisionBase({ operacion: null, factura: null });
  assert.equal(noExiste.anulable, false);
  if (!noExiste.anulable) { assert.equal(noExiste.codigo, 'VENTA_NO_ENCONTRADA'); assert.equal(noExiste.status, 404); }
  const noEsVenta = decisionBase({ operacion: { ...opVentaAnulable(), tipo: 'abono' } });
  assert.equal(noEsVenta.anulable, false);
  if (!noEsVenta.anulable) assert.equal(noEsVenta.codigo, 'VENTA_NO_ANULABLE');
});

test('anulación: ya anulada no se anula dos veces (operación o factura)', () => {
  for (const extra of [
    { operacion: { ...opVentaAnulable(), estado: 'anulada' } },
    { factura: { ...facturaAnulable(), estado: 'Anulada', saldoRuta: 0, cobrosRuta: 0 } },
  ]) {
    const d = decisionBase(extra);
    assert.equal(d.anulable, false);
    if (!d.anulable) { assert.equal(d.codigo, 'VENTA_YA_ANULADA'); assert.equal(d.status, 409); }
  }
});

test('anulación: con abonos posteriores se rechaza con VENTA_CON_ABONOS', () => {
  // cobrosRuta creció de 1 (pagado al vender) a 2: hubo un abono después.
  const d = decisionBase({ factura: { ...facturaAnulable(), saldoRuta: 1, cobrosRuta: 2 } });
  assert.equal(d.anulable, false);
  if (!d.anulable) {
    assert.equal(d.codigo, 'VENTA_CON_ABONOS');
    assert.match(d.error, /abonos/);
  }
});

test('anulación: factura autorizada, con cuenta por cobrar u otro canal no es anulable', () => {
  const casos: Array<Record<string, any>> = [
    { factura: { ...facturaAnulable(), estadoSRI: 'Autorizado' } },
    { factura: { ...facturaAnulable(), estado: 'Emitida' } },
    { tieneCuentaPorCobrar: true },
    { factura: { ...facturaAnulable(), canal: 'pos' } },
    { factura: null },
    { operacion: { ...opVentaAnulable(), estado: 'error' } },
  ];
  for (const extra of casos) {
    const d = decisionBase(extra);
    assert.equal(d.anulable, false, JSON.stringify(extra));
    if (!d.anulable) assert.equal(d.codigo, 'VENTA_NO_ANULABLE');
  }
});

test('anulación: tipo registrado e idempotente como toda operación de ruta', () => {
  assert.ok((RUTA_TIPOS as readonly string[]).includes('anulacion'));
  const guardada = { tipo: 'anulacion', resultado: { anulada: true, ventaUuid: 'v1', total: 3, pagado: 1 } };
  assert.deepEqual(decisionIdempotente(guardada),
    { duplicada: true, resultado: { anulada: true, ventaUuid: 'v1', total: 3, pagado: 1 } });
});

test('cierre con anulación: mismo día neto cero, sin doble conteo', () => {
  const ops = [
    { tipo: 'venta', estado: 'anulada', detalle: { metodo: 'efectivo' }, resultado: { total: 3, pagado: 1 } },
    { tipo: 'anulacion', estado: 'registrada', detalle: { metodo: 'efectivo', pagado: 1 }, resultado: { total: 3, pagado: 1 } },
    { tipo: 'venta', estado: 'registrada', detalle: { metodo: 'efectivo' }, resultado: { total: 2, pagado: 2 } },
  ];
  // La venta anulada suma en su fecha y la anulación resta en la suya:
  // 1 − 1 + 2 = 2. Saltar la anulada y restar daría 1 (doble conteo).
  assert.equal(efectivoEsperadoRuta(ops), 2);
});

test('cierre con anulación: otro día resta la devolución; por transferencia no toca la caja', () => {
  assert.equal(efectivoEsperadoRuta([
    { tipo: 'anulacion', detalle: { metodo: 'efectivo', pagado: 1 }, resultado: { pagado: 1 } },
    { tipo: 'abono', detalle: { metodo: 'efectivo' }, resultado: { monto: 5 } },
  ]), 4);
  assert.equal(efectivoEsperadoRuta([
    { tipo: 'venta', estado: 'anulada', detalle: { metodo: 'deuna' }, resultado: { pagado: 3 } },
    { tipo: 'anulacion', detalle: { metodo: 'deuna', pagado: 3 }, resultado: { pagado: 3 } },
  ]), 0);
});

test('anulación: todas las lecturas de la transacción van antes que las escrituras', async () => {
  const { readFileSync } = await import('node:fs');
  const fuente = readFileSync(new URL('../src/lib/ruta-admin.ts', import.meta.url), 'utf8');
  const fn = fuente.slice(fuente.indexOf('export async function rutaAnularVenta'),
    fuente.indexOf('async function operacionSimple'));
  assert.ok(fn.length > 0, 'existe rutaAnularVenta');
  const primeraEscritura = Math.min(...[
    'applyMovesInTx(tx', 'ajustarCargasElegidas(tx', 'tx.delete(', 'tx.update(', 'tx.set(',
  ].map((m) => { const p = fn.indexOf(m); assert.ok(p > 0, `escritura ${m}`); return p; }));
  for (const m of fn.matchAll(/tx\.get\(/g)) {
    assert.ok((m.index ?? 0) < primeraEscritura, 'ninguna lectura después de la primera escritura');
  }
  assert.ok(fn.indexOf('decisionAnulacionVenta(') < primeraEscritura,
    'la decisión de anulabilidad va antes de escribir');
});

test('detalle de deudor: cantidad + descripción, máximo 3 ítems, viaja en agruparDeudores', () => {
  assert.equal(detalleItemsFactura([
    { descripcion: 'Jamaica', cantidad: 2 }, { descripcion: 'Café', cantidad: 1 },
  ]), '2 Jamaica · 1 Café');
  assert.equal(detalleItemsFactura([
    { descripcion: 'Jamaica', cantidad: 2 }, { descripcion: 'Café', cantidad: 1 },
    { descripcion: 'Boldo', cantidad: 3 }, { descripcion: 'Sábila', cantidad: 1 },
  ]), '2 Jamaica · 1 Café · 3 Boldo …');
  assert.equal(detalleItemsFactura([{ nombre: 'Ortiga', cantidad: 0.5 }]), '0.5 Ortiga');
  assert.equal(detalleItemsFactura([]), '');
  assert.equal(detalleItemsFactura(undefined), '');
  const r = agruparDeudores([
    { facturaId: 'f1', clienteId: 'c1', clienteNombre: 'Ana', saldo: 2, origen: 'ruta', detalle: '2 Jamaica' },
  ]);
  assert.equal(r[0].facturas[0].detalle, '2 Jamaica');
});

// ---- Carga cruzando medianoche / otra sesión (venta $13, 2026-12-30) ----

const cargaDe = (fecha: string, uid: string, cargado: number, estadoDia = 'abierto') => ({
  docId: `${fecha}_${uid}`, fecha, uid, estadoDia,
  items: { jamaica: { nombre: 'JAMAICA CON DULCE', cargado, vendido: 0, consumo: 0, merma: 0, traspasoNeto: 0 } },
});

test('cargar 5 + 8 acumula 13 y vender 13 entra aunque inventario sea menor', () => {
  let items = aplicarCambiosCarga({}, [{ productoId: 'jamaica', nombre: 'JAMAICA CON DULCE', campo: 'cargado', delta: 5 }]);
  items = aplicarCambiosCarga(items, [{ productoId: 'jamaica', nombre: 'JAMAICA CON DULCE', campo: 'cargado', delta: 8 }]);
  assert.equal(items.jamaica.cargado, 13);
  const d = decisionStockRuta({ stockInventario: 2, cargaRestante: restanteCarga(items.jamaica), cantidad: 13 });
  assert.deepEqual([d.alcanza, d.descuentoInventario, d.faltanteInventario], [true, 2, 11]);
});

test('venta pasada la medianoche encuentra la carga de ayer sin cerrar', () => {
  const elegida = elegirCargaRuta([cargaDe('2026-12-29', 'cesar', 13)],
    { productoId: 'jamaica', fecha: '2026-12-30', uid: 'cesar' });
  assert.equal(elegida?.docId, '2026-12-29_cesar');
  assert.equal(fechaAnteriorRuta('2026-12-30'), '2026-12-29');
  assert.equal(fechaAnteriorRuta('2027-01-01'), '2026-12-31');
});

test('Johanna carga y César factura: la carga de hoy de otra persona manda', () => {
  const elegida = elegirCargaRuta([cargaDe('2026-12-30', 'johanna', 13)],
    { productoId: 'jamaica', fecha: '2026-12-30', uid: 'cesar' });
  assert.equal(elegida?.uid, 'johanna');
});

test('prioridad: mi carga de hoy sobre la de ayer; día cerrado no presta carga', () => {
  const elegida = elegirCargaRuta(
    [cargaDe('2026-12-29', 'cesar', 13), cargaDe('2026-12-30', 'cesar', 4)],
    { productoId: 'jamaica', fecha: '2026-12-30', uid: 'cesar' });
  assert.equal(elegida?.fecha, '2026-12-30');
  assert.equal(elegirCargaRuta([cargaDe('2026-12-29', 'cesar', 13, 'cerrado')],
    { productoId: 'jamaica', fecha: '2026-12-30', uid: 'cesar' }), null);
});

test('inventario 15, cargar 13, vender 13 y cerrar: no queda en cero, queda lo no vendido', () => {
  // La carga suma existencia una sola vez (paso 1) y la venta descuenta
  // solo lo vendido: 15 + 13 − 13 = 15. Antes la carga no sumaba y la
  // venta drenaba productos.cantidad hasta cero con stock físico.
  const trasCarga = existenciaTrasCargaRuta(15, 13);
  assert.equal(trasCarga, 28);
  const d = decisionStockRuta({ stockInventario: trasCarga, cargaRestante: 13, cantidad: 13 });
  assert.deepEqual([d.alcanza, d.descuentoInventario, d.faltanteInventario], [true, 13, 0]);
  assert.equal(trasCarga - d.descuentoInventario, 15);
  assert.equal(existenciaTrasCargaRuta(0, 126), 126);
});

test('vender 14 con 13 cargadas rechaza diciendo quedan 13 y se pidieron 14', () => {
  const d = decisionStockRuta({ stockInventario: 0, cargaRestante: 13, cantidad: 14 });
  assert.equal(d.alcanza, false);
  const msg = mensajeStockInsuficienteRuta({ nombre: 'JAMAICA CON DULCE', disponible: d.disponible, pedido: 14, enCarga: d.enCarga });
  assert.match(msg, /quedan 13 y se pidieron 14/);
});
