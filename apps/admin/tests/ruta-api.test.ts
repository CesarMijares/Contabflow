import assert from 'node:assert/strict';
import test from 'node:test';
import { can } from '../src/lib/access';
import { filtrarOperaciones, kpisRuta, type RutaOperacion } from '../src/lib/ruta-api';

const op = (parcial: Partial<RutaOperacion>): RutaOperacion => ({
  id: 'x', companyId: 'c1', companyName: 'Carpa', tipo: 'venta', estado: 'registrada',
  fecha: '2026-12-25', email: 'johanna@ejemplo.ec', monto: 1, intentosDuplicados: 0,
  error: '', detalle: {}, resultado: {}, createdAt: null, ...parcial,
});

test('el panel de ruta es solo para superadmin', () => {
  assert.equal(can('superadmin', 'ruta:view'), true);
  assert.equal(can('operaciones', 'ruta:view'), false);
  assert.equal(can('soporte', 'ruta:view'), false);
  assert.equal(can('lectura', 'ruta:view'), false);
});

test('filtros del panel: ventas, abonos, pendientes y duplicados', () => {
  const ops = [
    op({ id: '1', tipo: 'venta' }),
    op({ id: '2', tipo: 'abono', intentosDuplicados: 2 }),
    op({ id: '3', tipo: 'abono', estado: 'error', error: 'transacción repetida' }),
  ];
  assert.deepEqual(filtrarOperaciones(ops, 'venta').map((o) => o.id), ['1']);
  assert.deepEqual(filtrarOperaciones(ops, 'abono').map((o) => o.id), ['2', '3']);
  assert.deepEqual(filtrarOperaciones(ops, 'pendiente').map((o) => o.id), ['3']);
  assert.deepEqual(filtrarOperaciones(ops, 'duplicada').map((o) => o.id), ['2']);
  assert.deepEqual(filtrarOperaciones(ops, 'todos', 'repetida').map((o) => o.id), ['3']);
});

test('KPIs del día sin contar errores como ventas', () => {
  const k = kpisRuta([
    op({ tipo: 'venta', monto: 2 }), op({ tipo: 'venta', monto: 1 }),
    op({ tipo: 'abono', monto: 5, intentosDuplicados: 1 }),
    op({ tipo: 'venta', monto: 9, estado: 'error' }),
    op({ tipo: 'venta', monto: 7, fecha: '2026-12-24' }),
  ], '2026-12-25');
  assert.deepEqual(k, {
    ventasHoy: 2, montoVentasHoy: 3, cobrosHoy: 5,
    pendientes: 0, errores: 1, duplicadosBloqueados: 1,
  });
});
