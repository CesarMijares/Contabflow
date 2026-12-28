import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  TOQUES,
  cantidadesRepetidas,
  clientesDelPasillo,
  decisionDeshacer,
  franjaLlevo,
  ordenarCobros,
  parsePosicionRecorrido,
  posicionInicial,
  siguienteCliente,
} from '../src/lib/recorrido';
import type { Asociacion, Cliente, Deudor } from '../src/lib/tipos';

/* Proceso aprobado por César (2026-12-27): recorrer vendiendo/fiado y
   después cobrar. Venta en 3 toques, paso en 2, cobro en 1. */
const catalogo: Asociacion[] = [
  {
    id: '9oct',
    nombre: '9 de Octubre',
    pasillos: [
      { id: 'p1', nombre: 'Pasaje 1', bloques: 0 },
      { id: 'p2', nombre: 'Pasaje 2', bloques: 0 },
    ],
  },
  { id: '22ene', nombre: '22 de Enero', pasillos: [{ id: 'p1', nombre: 'Pasaje 1', bloques: 0 }] },
];

const cliente = (id: string, aso: string, pas: string, saldo = 0): Cliente => ({
  id,
  nombre: id,
  identificacion: '',
  email: '',
  telefono: '',
  direccion: '',
  ubicacion: { asociacionId: aso, pasilloId: pas, bloque: null, local: '', referencia: '' },
  ubicacionTexto: '',
  saldo,
});

const clientes = [
  cliente('las-mochilas', '9oct', 'p2'),
  cliente('dona-carmen', '9oct', 'p2', 3),
  cliente('local-telas', '9oct', 'p2'),
  cliente('otro-pasillo', '9oct', 'p1'),
  cliente('otra-asociacion', '22ene', 'p1'),
  { ...cliente('sin-ubicacion', '', ''), ubicacion: null },
];

test('pasillo recordado: se valida contra el catálogo y si no existe se parte del primero', () => {
  assert.deepEqual(parsePosicionRecorrido({ asociacionId: '9oct', pasilloId: 'p2' }, catalogo), {
    asociacionId: '9oct',
    pasilloId: 'p2',
  });
  assert.equal(parsePosicionRecorrido({ asociacionId: '9oct', pasilloId: 'p9' }, catalogo), null);
  assert.equal(parsePosicionRecorrido('basura', catalogo), null);
  assert.deepEqual(posicionInicial(null, catalogo), { asociacionId: '9oct', pasilloId: 'p1' });
  assert.deepEqual(
    posicionInicial({ asociacionId: '22ene', pasilloId: 'p1' }, catalogo),
    { asociacionId: '22ene', pasilloId: 'p1' },
  );
});

test('vender: solo los locales del pasillo, siguiente destacado y saltado fuera de la vuelta', () => {
  const posicion = { asociacionId: '9oct', pasilloId: 'p2' };
  assert.deepEqual(
    clientesDelPasillo(clientes, posicion).map((c) => c.id),
    ['las-mochilas', 'dona-carmen', 'local-telas'],
  );
  assert.equal(siguienteCliente(clientes, posicion)?.id, 'las-mochilas');
  const fuera = new Set(['las-mochilas']);
  assert.equal(siguienteCliente(clientes, posicion, fuera)?.id, 'dona-carmen');
  assert.equal(siguienteCliente(clientes, posicion, new Set(['las-mochilas', 'dona-carmen', 'local-telas'])), null);
});

test('cobrar: primero el pasillo donde está, quedan N en este pasillo y saltados fuera', () => {
  const deudor = (id: string, aso: string, pas: string, saldo: number): Deudor => ({
    clienteId: id,
    clienteNombre: id,
    saldo,
    facturas: [],
    ubicacion: { asociacionId: aso, pasilloId: pas, bloque: null, local: '', referencia: '' },
    ubicacionTexto: '',
  });
  const deudores = [
    deudor('lejos', '22ene', 'p1', 5),
    deudor('dona-carmen', '9oct', 'p2', 3),
    deudor('las-mochilas', '9oct', 'p2', 1),
    deudor('sin-deuda', '9oct', 'p2', 0),
  ];
  const { ordenados, quedanEnPasillo } = ordenarCobros(deudores, { asociacionId: '9oct', pasilloId: 'p2' });
  assert.deepEqual(ordenados.map((d) => d.clienteId), ['dona-carmen', 'las-mochilas', 'lejos']);
  assert.equal(quedanEnPasillo, 2);
  const trasSaltar = ordenarCobros(deudores, { asociacionId: '9oct', pasilloId: 'p2' }, new Set(['dona-carmen']));
  assert.deepEqual(trasSaltar.ordenados.map((d) => d.clienteId), ['las-mochilas', 'lejos']);
  assert.equal(trasSaltar.quedanEnPasillo, 1);
});

test('franja Llevo: restante de la carga, nunca negativo y corta', () => {
  const items = [
    { productoId: 'a', nombre: 'Jamaica', cargado: 10, vendido: 1, consumo: 0, merma: 0, traspasoNeto: 0, restante: 9 },
    { productoId: 'b', nombre: 'Sábila', cargado: 12, vendido: 12, consumo: 0, merma: 0, traspasoNeto: 0, restante: 0 },
    { productoId: 'c', nombre: 'Café', cargado: 6, vendido: 8, consumo: 0, merma: 0, traspasoNeto: 0, restante: -2 },
  ];
  assert.deepEqual(franjaLlevo(items), [{ nombre: 'Jamaica', restante: 9 }]);
});

test('repetir última venta y deshacer seguro en cola o sincronizado', () => {
  assert.deepEqual(
    cantidadesRepetidas([
      { productoId: 'jamaica', nombre: 'Jamaica', cantidad: 2 },
      { productoId: 'jamaica', nombre: 'Jamaica', cantidad: 1 },
      { productoId: 'cafe', nombre: 'Café', cantidad: 0 },
    ]),
    { jamaica: 3 },
  );
  assert.equal(decisionDeshacer(true), 'retirar-de-cola');
  assert.equal(decisionDeshacer(false), 'reverso-servidor');
});

test('conteo de toques del proceso aprobado', () => {
  assert.equal(TOQUES.ventaLocal.length, 3);
  assert.equal(TOQUES.clienteDePaso.length, 2);
  assert.equal(TOQUES.cobro.length, 1);
});

test('pantallas del proceso en la PWA: dónde estoy, Cobrado/Fiado, Deshacer y siguiente cobro', () => {
  const pagina = readFileSync(new URL('../src/app/page.tsx', import.meta.url), 'utf8');
  assert.match(pagina, /¿Dónde estoy\?/);
  assert.match(pagina, /En tu recorrido/);
  assert.match(pagina, /Cliente de paso/);
  assert.match(pagina, /Repetir última venta/);
  assert.match(pagina, /Deshacer/);
  assert.match(pagina, /registrado/);
  assert.match(pagina, /Siguiente cobro/);
  assert.match(pagina, /Cobró/);
  assert.match(pagina, /No está/);
  assert.match(pagina, /quedanEnPasillo|Quedan .* cobros en este pasillo/);
  assert.match(pagina, /\/api\/ruta\/ventas\/anular/);
});
