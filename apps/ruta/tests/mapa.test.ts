import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PUNTO_CARPA, puntoDesdeGps, puntoUbicacion, rutaCobro, textoDistancia } from '../src/lib/mapa';
import type { Asociacion, Deudor } from '../src/lib/tipos';

const catalogo: Asociacion[] = [
  {
    id: 'a-oct',
    nombre: '9 de Octubre',
    pasillos: [
      { id: 'p1', nombre: 'Pasaje 1', bloques: 0 },
      { id: 'p3', nombre: 'Pasaje 3', bloques: 0 },
      { id: 'p6', nombre: 'Pasaje 6', bloques: 0 },
    ],
  },
  { id: 'a-uni', nombre: 'Unidad Nacional', pasillos: [{ id: 'p-rosas', nombre: 'Las Rosas', bloques: 0 }] },
  { id: 'a-ene', nombre: '22 de Enero', pasillos: [{ id: 'p-e1', nombre: 'Pasaje 1', bloques: 0 }] },
];

const deudor = (id: string, asociacionId: string, pasilloId: string, local = '10', saldo = 2): Deudor => ({
  clienteId: id,
  clienteNombre: `Cliente ${id}`,
  saldo,
  facturas: [],
  ubicacion: { asociacionId, pasilloId, bloque: null, local, referencia: '' },
  ubicacionTexto: '',
});

test('marcadores por pasillo del croquis; sin ubicación no se inventa punto', () => {
  const p3 = puntoUbicacion({ asociacionId: 'a-oct', pasilloId: 'p3', bloque: null, local: '118', referencia: '' }, catalogo);
  const p6 = puntoUbicacion({ asociacionId: 'a-oct', pasilloId: 'p6', bloque: null, local: '118', referencia: '' }, catalogo);
  assert.ok(p3 && p6);
  assert.ok(p6.x > p3.x, 'Pasaje 6 está a la derecha de Pasaje 3 en el plano');
  assert.equal(puntoUbicacion(null, catalogo), null);
  assert.equal(
    puntoUbicacion({ asociacionId: 'no-existe', pasilloId: 'x', bloque: null, local: '', referencia: '' }, catalogo),
    null,
  );
});

test('ruta de cobro: vecino más cercano desde la posición, numerada desde 1', () => {
  const deudores = [
    deudor('lejos', 'a-oct', 'p6'),
    deudor('cerca', 'a-ene', 'p-e1'),
    deudor('medio', 'a-oct', 'p3'),
  ];
  const ruta = rutaCobro({ deudores, catalogo, posicion: { x: 10, y: 50 } });
  assert.deepEqual(
    ruta.map((p) => p.deudor.clienteId),
    ['cerca', 'medio', 'lejos'],
  );
  assert.deepEqual(
    ruta.map((p) => p.orden),
    [1, 2, 3],
  );
  assert.match(ruta[0].textoDistancia, /pasillo/);
});

test('al saltar o cobrar, la ruta se recalcula y el siguiente cambia', () => {
  const deudores = [deudor('a', 'a-ene', 'p-e1'), deudor('b', 'a-oct', 'p3'), deudor('c', 'a-oct', 'p6')];
  const posicion = { x: 10, y: 50 };
  assert.equal(rutaCobro({ deudores, catalogo, posicion })[0].deudor.clienteId, 'a');
  const trasSaltar = rutaCobro({ deudores, catalogo, posicion, saltados: new Set(['a']) });
  assert.deepEqual(
    trasSaltar.map((p) => p.deudor.clienteId),
    ['b', 'c'],
  );
  // Cobrado: ya no viene en deudores (o saldo 0) y sale de la ruta.
  const trasCobrar = rutaCobro({
    deudores: deudores.map((d) => (d.clienteId === 'a' ? { ...d, saldo: 0 } : d)),
    catalogo,
    posicion,
  });
  assert.equal(trasCobrar[0].deudor.clienteId, 'b');
});

test('posición manual sin GPS: la ruta parte de donde Johanna marca «Estoy aquí»', () => {
  const deudores = [deudor('oeste', 'a-ene', 'p-e1'), deudor('este', 'a-oct', 'p6')];
  assert.equal(rutaCobro({ deudores, catalogo, posicion: PUNTO_CARPA })[0].deudor.clienteId, 'este');
  assert.equal(rutaCobro({ deudores, catalogo, posicion: { x: 12, y: 50 } })[0].deudor.clienteId, 'oeste');
});

test('deudor sin ubicación va después, sin fingir distancia', () => {
  const sinUbicacion: Deudor = { clienteId: 's', clienteNombre: 'Sin ubicación', saldo: 1, facturas: [], ubicacion: null };
  const ruta = rutaCobro({ deudores: [sinUbicacion, deudor('a', 'a-ene', 'p-e1')], catalogo, posicion: PUNTO_CARPA });
  assert.equal(ruta[0].deudor.clienteId, 'a');
  assert.equal(ruta[1].punto, null);
  assert.match(ruta[1].textoDistancia, /sin ubicación/);
});

test('GPS se proyecta al plano y se limita; distancia en pasillos, no metros', () => {
  const centro = puntoDesdeGps(-1.2695, -78.6127);
  assert.deepEqual(centro, { x: 50, y: 50 });
  const lejos = puntoDesdeGps(-1.2, -78.5);
  assert.ok(lejos.x <= 97 && lejos.y >= 3);
  assert.match(textoDistancia({ x: 10, y: 50 }, { x: 11, y: 50 }), /este pasillo/);
  assert.doesNotMatch(textoDistancia({ x: 10, y: 50 }, { x: 60, y: 50 }), /metros|m\b/);
});
