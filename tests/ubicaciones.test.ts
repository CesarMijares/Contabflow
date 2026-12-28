import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientesHuerfanos, compararRecorrido, plantillaMayoristaTextil, sanitizarCatalogo, sanitizarUbicacion, textoUbicacion, type Ubicacion } from '../src/lib/ubicaciones';

const cat = plantillaMayoristaTextil();
const pu = cat.find((a) => a.nombre === 'Pueblos Unidos')!;
const en = (pasillo: string, bloque: number | null, local: string): Ubicacion => ({ asociacionId: pu.id, pasilloId: pu.pasillos.find((p) => p.nombre === pasillo)!.id, bloque, local, referencia: '' });

test('la plantilla del Mayorista Textil es válida y cada asociación tiene su cantidad de pasillos', () => {
  const r = sanitizarCatalogo(cat);
  assert.ok('asociaciones' in r);
  assert.deepEqual(cat.map((a) => a.pasillos.length), [8, 5, 6, 2, 3, 8, 5, 1]);
  assert.deepEqual(pu.pasillos.map((p) => p.bloques), [3, 3, 3, 3, 3, 3, 3, 2]);
  // Corrección de César (2026-12-24): 9 de Octubre seis pasajes, 22 de Enero tres, Las Rosas en Unidad Nacional.
  const pasajes = (nombre: string) => cat.find((a) => a.nombre === nombre)!.pasillos.map((p) => p.nombre);
  assert.deepEqual(pasajes('9 de Octubre'), ['Pasaje 1', 'Pasaje 2', 'Pasaje 3', 'Pasaje 4', 'Pasaje 5', 'Pasaje 6']);
  assert.deepEqual(pasajes('22 de Enero'), ['Pasaje 1', 'Pasaje 2', 'Pasaje 3']);
  assert.ok(pasajes('Unidad Nacional').includes('Las Rosas'));
  assert.ok(!pasajes('22 de Enero').includes('Las Rosas'));
});

test('rechaza nombres vacíos o repetidos, ids repetidos y bloques fuera de rango', () => {
  const a = { id: 'a', nombre: 'Baños', pasillos: [{ id: 'p', nombre: 'Uno', bloques: 1 }] };
  const falla = (x: unknown) => assert.ok('error' in sanitizarCatalogo(x));
  falla('x');
  falla([{ ...a, nombre: ' ' }]);
  falla([a, { ...a, id: 'b', nombre: 'banos' }]);
  falla([a, { ...a, nombre: 'Otra' }]);
  falla([{ ...a, pasillos: [{ ...a.pasillos[0], bloques: 21 }] }]);
  falla([{ ...a, pasillos: [{ id: 'p', nombre: 'Uno' }, { id: 'q', nombre: 'UNO' }] }]);
});

test('la ubicación exige un pasillo de esa asociación y un bloque que exista; el resto es libre', () => {
  assert.deepEqual(sanitizarUbicacion(null, cat), { ubicacion: null });
  assert.ok('error' in sanitizarUbicacion({ asociacionId: pu.id }, cat));
  assert.ok('error' in sanitizarUbicacion({ ...en('Baños', 4, '') }, cat));
  assert.ok('error' in sanitizarUbicacion(en('Quisapincha', 3, ''), cat));
  assert.ok('error' in sanitizarUbicacion({ asociacionId: cat[0].id, pasilloId: cat[0].pasillos[0].id, bloque: 1 }, cat));
  assert.deepEqual(sanitizarUbicacion({ ...en('Baños', 2, ' 213 '), extra: 1 }, cat), { ubicacion: en('Baños', 2, '213') });
});

test('texto y orden del recorrido', () => {
  assert.equal(textoUbicacion(en('Baños', 2, '213'), cat), 'Pueblos Unidos · Pasillo Baños · Bloque 2 · Local 213');
  const nueve = cat[2];
  assert.equal(textoUbicacion({ asociacionId: nueve.id, pasilloId: nueve.pasillos[1].id, bloque: null, local: 'Esquina', referencia: '' }, cat), '9 de Octubre · Pasaje 2 · Esquina');
  // Sin número de local visible: asociación · pasillo, sin huecos.
  assert.equal(textoUbicacion({ asociacionId: nueve.id, pasilloId: nueve.pasillos[1].id, bloque: null, local: '', referencia: '' }, cat), '9 de Octubre · Pasaje 2');
  const l = [null, en('Mocha', 1, '451'), en('Baños', 3, '9'), en('Baños', 1, '20'), en('Baños', 1, '3')];
  assert.deepEqual([...l].sort((a, b) => compararRecorrido(a, b, cat)).map((u) => u?.local), ['3', '20', '9', '451', undefined]);
});

test('no deja quitar lo que usan los clientes', () => {
  const u = [en('Baños', 3, '1'), en('Baños', 3, '2'), null];
  assert.equal(clientesHuerfanos(cat, cat, u), null);
  assert.match(clientesHuerfanos(cat.map((a) => (a.id === pu.id ? { ...a, pasillos: a.pasillos.map((p) => ({ ...p, bloques: 2 })) } : a)), cat, u)!, /bloque 3 de Baños: hay 2 clientes/);
  assert.match(clientesHuerfanos(cat.map((a) => (a.id === pu.id ? { ...a, pasillos: a.pasillos.filter((p) => p.nombre !== 'Baños') } : a)), cat, u)!, /pasillo Baños/);
  assert.match(clientesHuerfanos([], cat, u)!, /asociación Pueblos Unidos/);
});
