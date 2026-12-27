import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contarSinStock, productosVisibles, stockDisponible } from '../src/lib/calculos';
import type { CargaItem, Producto } from '../src/lib/tipos';

const prod = (id: string, stock: number): Producto => ({
  id,
  codigo: id,
  nombre: `Producto ${id}`,
  precio: 1,
  stock,
  unidad: 'unidad',
  tarifaIva: 0,
  tipo: 'producto',
});

const carga = (productoId: string, restante: number): CargaItem => ({
  productoId,
  nombre: productoId,
  cargado: restante,
  vendido: 0,
  consumo: 0,
  merma: 0,
  traspasoNeto: 0,
  restante,
});

test('stock 0 queda oculto por defecto y con stock se ve', () => {
  const productos = [prod('jamaica', 15), prod('boldo', 0), prod('sabila', 10)];
  const visibles = productosVisibles(productos, { mostrarSinStock: false });
  assert.deepEqual(visibles.map((p) => p.id), ['jamaica', 'sabila']);
  assert.equal(contarSinStock(productos), 1);
});

test('el interruptor «Mostrar sin stock» vuelve a mostrarlos todos', () => {
  const productos = [prod('jamaica', 15), prod('boldo', 0)];
  const visibles = productosVisibles(productos, { mostrarSinStock: true });
  assert.deepEqual(visibles.map((p) => p.id), ['jamaica', 'boldo']);
});

test('si está en la carga del día manda lo que queda de la carga', () => {
  const productos = [prod('jamaica', 15), prod('ortiga', 10)];
  const cargaDia = [carga('jamaica', 0), carga('ortiga', 3)];
  assert.equal(stockDisponible(productos[0], cargaDia), 0);
  assert.equal(stockDisponible(productos[1], cargaDia), 3);
  const visibles = productosVisibles(productos, { mostrarSinStock: false, cargaDia });
  assert.deepEqual(visibles.map((p) => p.id), ['ortiga']);
});

test('un producto ya elegido en la venta en curso no desaparece', () => {
  const productos = [prod('jamaica', 0), prod('boldo', 0)];
  const visibles = productosVisibles(productos, {
    mostrarSinStock: false,
    cantidades: { jamaica: 2 },
  });
  assert.deepEqual(visibles.map((p) => p.id), ['jamaica']);
});

test('stock negativo o no numérico cuenta como sin stock', () => {
  const productos = [prod('a', -3), prod('b', Number.NaN)];
  assert.equal(productosVisibles(productos, { mostrarSinStock: false }).length, 0);
  assert.equal(contarSinStock(productos), 2);
});
