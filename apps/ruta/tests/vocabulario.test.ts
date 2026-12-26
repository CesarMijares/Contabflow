import assert from 'node:assert/strict';
import test from 'node:test';
import { esDemoRestaurante, vocabulario } from '../src/lib/vocabulario';

test('solo la empresa demo exacta ve Locales y platos del día', () => {
  assert.equal(esDemoRestaurante('Restaurante — DEMO'), true);
  assert.equal(esDemoRestaurante('Ruta Mayorista — PRUEBA'), false);
  assert.equal(esDemoRestaurante('Restaurante — DEMO 2'), false);
  assert.equal(esDemoRestaurante(null), false);
  assert.equal(vocabulario('Restaurante — DEMO').pestanaRuta, 'Locales');
  assert.equal(vocabulario('Restaurante — DEMO').esRestaurante, true);
  assert.equal(vocabulario('Restaurante — DEMO').titulo, 'Restaurante · Salón');
});

test('Ruta Mayorista no cambia para Johanna', () => {
  const v = vocabulario('Ruta Mayorista — PRUEBA');
  assert.equal(v.titulo, 'Ruta Mayorista');
  assert.equal(v.pestanaRuta, 'Ruta');
  assert.equal(v.lista, 'Clientes en orden de recorrido');
  assert.equal(vocabulario(undefined).pestanaRuta, 'Ruta');
  assert.equal(v.esRestaurante, false);
});
