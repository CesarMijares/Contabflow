import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  cantidadDicha,
  deudoresDelPasillo,
  interpretarVoz,
  requiereConfirmacion,
  tieneReconocimientoVoz,
  type ContextoVoz,
} from '../src/lib/voz';
import type { Asociacion, Cliente, Deudor, Producto } from '../src/lib/tipos';

/* Control por voz aprobado por César (2026-12-29): vocabulario cerrado
   dinámico, consultas directas y registro solo tras «Entendí esto». */
const asociaciones: Asociacion[] = [
  {
    id: '9oct',
    nombre: '9 de Octubre',
    pasillos: [
      { id: 'p1', nombre: 'Pasaje 1', bloques: 0 },
      { id: 'p2', nombre: 'Pasaje 2', bloques: 2 },
      { id: 'p3', nombre: 'Pasaje 3', bloques: 0 },
    ],
  },
  { id: '22ene', nombre: '22 de Enero', pasillos: [{ id: 'p1', nombre: 'Pasaje 1', bloques: 0 }] },
  { id: 'unac', nombre: 'Unidad Nacional', pasillos: [{ id: 'rosas', nombre: 'Las Rosas', bloques: 0 }] },
];

const producto = (id: string, nombre: string, precio = 1): Producto => ({
  id, nombre, precio, codigo: '', stock: 10, unidad: 'unidad', tarifaIva: 0, tipo: 'producto',
});
const productos = [
  producto('jam-dulce', 'Jamaica con dulce'),
  producto('jam-sin', 'Jamaica sin dulce'),
  producto('sabila', 'Sábila'),
  producto('boldo', 'Boldo'),
  producto('ortiga', 'Ortiga'),
  producto('te', 'Té zhi tea'),
  producto('cafe', 'Café'),
  producto('jam-sabila', 'Jamaica con sábila'),
  producto('jam-boldo', 'Jamaica con boldo'),
];

const cliente = (id: string, nombre: string, saldo = 0, bloque: number | null = null, local = ''): Cliente => ({
  id, nombre, saldo, identificacion: '', email: '', telefono: '', direccion: '',
  ubicacion: { asociacionId: '9oct', pasilloId: 'p2', bloque, local, referencia: '' },
  ubicacionTexto: `9 de Octubre · Pasaje 2${local ? ` · Local ${local}` : ''}`,
});
const clientes = [
  cliente('mochilas', 'Las mochilas'),
  cliente('carmen', 'Doña Carmen', 3, 1, '22'),
  cliente('lourdes', 'Distribuidora Lourdes', 5, 2, '10'),
  cliente('mocha490', 'Mocha 490', 7.5, 1, '490'),
  cliente('telas', 'Local de telas', 2, 2, '27'),
];
const deudores: Deudor[] = clientes
  .filter((c) => c.saldo > 0)
  .map((c) => ({
    clienteId: c.id, clienteNombre: c.nombre, saldo: c.saldo,
    facturas: [{ facturaId: `f-${c.id}`, clienteId: c.id, clienteNombre: c.nombre, saldo: c.saldo, numero: null, fecha: '2026-12-29', origen: 'ruta', detalle: '2 Jamaica' }],
    ubicacion: c.ubicacion, ubicacionTexto: c.ubicacionTexto,
  }));

const ctx: ContextoVoz = {
  productos, clientes, deudores, asociaciones,
  posicion: { asociacionId: '9oct', pasilloId: 'p2' },
};

test('cantidades: uno a veinte, docena y media docena', () => {
  assert.equal(cantidadDicha('una sábila'), 1);
  assert.equal(cantidadDicha('veinte cafés'), 20);
  assert.equal(cantidadDicha('una docena de jamaicas'), 12);
  assert.equal(cantidadDicha('media docena de boldo'), 6);
  assert.equal(cantidadDicha('3 ortigas'), 3);
});

test('venta fiada aprobada: «Dos jamaicas con dulce fiado a las mochilas» exige confirmación', () => {
  const c = interpretarVoz('Dos jamaicas con dulce fiado a las mochilas', ctx);
  assert.equal(c.tipo, 'venta');
  if (c.tipo !== 'venta') return;
  assert.equal(c.items[0].productoId, 'jam-dulce');
  assert.equal(c.items[0].cantidad, 2);
  assert.equal(c.accion, 'fiado');
  assert.equal(c.clienteId, 'mochilas');
  assert.equal(c.total, 2);
  assert.equal(requiereConfirmacion(c), true);
});

test('venta cobrada y cliente de paso: «Una sábila cobrado», «Tres cafés cliente de paso»', () => {
  const a = interpretarVoz('Una sábila cobrado', ctx);
  assert.equal(a.tipo, 'venta');
  if (a.tipo === 'venta') { assert.equal(a.accion, 'cobrado'); assert.equal(a.esPaso, true); }
  const b = interpretarVoz('Tres cafés cliente de paso', ctx);
  assert.equal(b.tipo, 'venta');
  if (b.tipo === 'venta') { assert.equal(b.items[0].cantidad, 3); assert.equal(b.clienteId, null); }
});

test('producto compuesto manda sobre el simple: «jamaica con sábila» no es «sábila»', () => {
  const c = interpretarVoz('Dos jamaica con sábila fiado a doña Carmen', ctx);
  assert.equal(c.tipo, 'venta');
  if (c.tipo === 'venta') assert.equal(c.items[0].productoId, 'jam-sabila');
});

test('forma corta ambigua «jamaica» pregunta con botones, no adivina', () => {
  const c = interpretarVoz('Una jamaica cobrado', ctx);
  assert.equal(c.tipo, 'ambiguo');
  if (c.tipo === 'ambiguo') {
    assert.ok(c.opciones.length >= 2);
    assert.ok(c.opciones.some((o) => o.etiqueta.includes('con dulce')));
    assert.ok(c.opciones.some((o) => o.etiqueta.includes('sin dulce')));
  }
});

test('Deuna y transferencia piden número de transacción antes de registrar', () => {
  const c = interpretarVoz('Una ortiga Deuna', ctx);
  assert.equal(c.tipo, 'venta');
  if (c.tipo === 'venta') { assert.equal(c.accion, 'deuna'); assert.equal(c.requiereTransaccion, true); }
});

test('fiado sin cliente identificado no se inventa', () => {
  assert.equal(interpretarVoz('Dos boldos fiado', ctx).tipo, 'no-entendido');
});

test('cobros: «Cobró doña Carmen», «pagó todo», «pagó dos dólares» exigen confirmación', () => {
  const a = interpretarVoz('Cobró doña Carmen', ctx);
  assert.equal(a.tipo, 'cobro');
  if (a.tipo === 'cobro') { assert.equal(a.clienteId, 'carmen'); assert.equal(a.monto, null); assert.equal(a.saldo, 3); }
  assert.equal(requiereConfirmacion(a), true);
  const b = interpretarVoz('Doña Carmen pagó dos dólares', ctx);
  assert.equal(b.tipo, 'cobro');
  if (b.tipo === 'cobro') assert.equal(b.monto, 2);
});

test('consulta de César: deudores del pasaje, todos los bloques, ordenados', () => {
  const c = interpretarVoz('Búscame todos los clientes que me deben en el pasaje, quiero todos los bloques', ctx);
  assert.equal(c.tipo, 'consulta-deudores');
  if (c.tipo !== 'consulta-deudores') return;
  assert.equal(c.asociacionId, '9oct');
  assert.equal(c.pasilloId, 'p2');
  assert.equal(c.todosBloques, true);
  assert.equal(requiereConfirmacion(c), false);
  const lista = deudoresDelPasillo(deudores, c.asociacionId, c.pasilloId);
  assert.deepEqual(lista.map((d) => d.clienteId), ['carmen', 'mocha490', 'lourdes', 'telas']);
});

test('consulta de César: «Búscame distribuidora Lourdes» abre su tarjeta', () => {
  const c = interpretarVoz('Búscame distribuidora Lourdes', ctx);
  assert.deepEqual(c, { tipo: 'buscar-cliente', clienteId: 'lourdes' });
});

test('consulta de César: «¿Cuánto me debe Mocha 490?»', () => {
  const c = interpretarVoz('¿Cuánto me debe Mocha 490?', ctx);
  assert.deepEqual(c, { tipo: 'cuanto-debe', clienteId: 'mocha490' });
});

test('recorrido y control: pasaje, asociación, siguiente, repetir, deshacer, cuánto llevo', () => {
  assert.deepEqual(interpretarVoz('Pasaje tres', ctx), { tipo: 'pasillo', asociacionId: '9oct', pasilloId: 'p3' });
  assert.deepEqual(interpretarVoz('Unidad Nacional', ctx), { tipo: 'pasillo', asociacionId: 'unac', pasilloId: 'rosas' });
  assert.equal(interpretarVoz('Siguiente local', ctx).tipo, 'siguiente-local');
  assert.equal(interpretarVoz('Repetir', ctx).tipo, 'repetir');
  assert.equal(interpretarVoz('Deshacer', ctx).tipo, 'deshacer');
  assert.equal(interpretarVoz('¿Cuánto llevo?', ctx).tipo, 'cuanto-llevo');
  assert.equal(interpretarVoz('¿Cuánto me deben?', ctx).tipo, 'cuanto-deben');
  assert.equal(interpretarVoz('No está', ctx).tipo, 'no-esta');
  assert.equal(interpretarVoz('Saltar', ctx).tipo, 'saltar');
  assert.equal(interpretarVoz('Cancelar', ctx).tipo, 'cancelar');
  assert.equal(interpretarVoz('Corregir', ctx).tipo, 'corregir');
});

test('frase libre no se entiende y no registra nada', () => {
  const c = interpretarVoz('Ponle lo de siempre a la señora de la esquina', ctx);
  assert.equal(c.tipo, 'no-entendido');
  assert.equal(requiereConfirmacion(c), false);
});

test('producto nuevo del catálogo se reconoce sin tocar código', () => {
  const c = interpretarVoz('Dos aguas de coco cobrado', {
    ...ctx, productos: [...productos, producto('coco', 'Agua de coco')],
  });
  assert.equal(c.tipo, 'venta');
  if (c.tipo === 'venta') assert.equal(c.items[0].productoId, 'coco');
});

test('navegador sin reconocimiento de voz se detecta y la app sigue con toques', () => {
  assert.equal(tieneReconocimientoVoz({}), false);
  assert.equal(tieneReconocimientoVoz(null), false);
  assert.equal(tieneReconocimientoVoz({ webkitSpeechRecognition: function () {} }), true);
  assert.equal(tieneReconocimientoVoz({ SpeechRecognition: function () {} }), true);
});

test('pantalla: botón Hablar, Escuchando, Entendí esto y confirmación obligatoria', () => {
  const page = readFileSync(new URL('../src/app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /btn-hablar/);
  assert.match(page, /Escuchando…/);
  assert.match(page, /Entendí esto/);
  assert.match(page, /Corregir hablando/);
  assert.match(page, /Empezar a cobrar/);
  assert.match(page, /es-EC/);
  assert.match(page, /Este teléfono no trae reconocimiento de voz/);
});
