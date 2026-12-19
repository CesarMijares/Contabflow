/** Centros de costo: validación del catálogo, líneas de asiento y Estado de Resultados por centro. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCostCenters, costCenterReport, SIN_CENTRO, validateCenterInput, type CostCenter } from '../src/lib/cost-centers';

const centers: CostCenter[] = [
  { id: 'amb', code: 'AMB', name: 'Matriz Ambato', active: true },
  { id: 'rio', code: 'RIO', name: 'Sucursal Riobamba', active: true },
  { id: 'fer', code: 'FER23', name: 'Feria 2023', active: false },
];
const types = new Map([
  ['banco', 'ASSET'],
  ['ventas', 'INCOME'],
  ['arriendo', 'EXPENSE'],
]);

test('catálogo: código en mayúsculas, sin espacios, y nombre obligatorio', () => {
  assert.deepEqual(validateCenterInput({ code: 'rio', name: 'Sucursal' }), { center: { code: 'RIO', name: 'Sucursal', active: true } });
  assert.ok('error' in validateCenterInput({ code: 'MUY LARGO CODIGO', name: 'x' }));
  assert.ok('error' in validateCenterInput({ code: 'A', name: ' ' }));
});

test('líneas: el centro solo queda en ingresos y gastos; inexistente, inactivo y obligatorio fallan', () => {
  const ok = applyCostCenters(
    [
      { accountId: 'arriendo', centroCostoId: 'rio' },
      { accountId: 'banco', centroCostoId: 'rio' },
    ],
    types,
    centers,
    false
  );
  assert.ok('lines' in ok);
  assert.deepEqual(ok.lines.map((l) => l.centroCostoId), ['rio', ''], 'en cuentas de balance se quita');
  assert.match((applyCostCenters([{ accountId: 'ventas', centroCostoId: 'x' }], types, centers, false) as any).error, /no existe/);
  assert.match((applyCostCenters([{ accountId: 'ventas', centroCostoId: 'fer' }], types, centers, false) as any).error, /inactivo/);
  assert.match((applyCostCenters([{ accountId: 'ventas' }, { accountId: 'banco' }], types, centers, true) as any).error, /línea 1/);
  assert.ok('lines' in applyCostCenters([{ accountId: 'banco' }], types, centers, true), 'obligatorio no aplica a balance');
});

test('reporte: columnas por centro, «Sin centro», revertidos y cierre fuera, totales que cuadran', () => {
  const accounts = [
    { id: 'banco', code: '1.1.1', name: 'Banco', type: 'ASSET' },
    { id: 'ventas', code: '4.1', name: 'Ventas', type: 'INCOME' },
    { id: 'arriendo', code: '5.2.03', name: 'Arriendos', type: 'EXPENSE' },
    { id: 'util', code: '3.07', name: 'Utilidad', type: 'EQUITY' },
  ];
  const entries = [
    { id: 'v1', date: '2026-03-01', status: 'POSTED' },
    { id: 'a1', date: '2026-03-31', status: 'POSTED' },
    { id: 'x', date: '2026-04-01', status: 'REVERSED' },
    { id: 'x-r', date: '2026-04-02', status: 'POSTED', reference: { module: 'reversal', operationId: 'x' } },
    { id: 'cierre', date: '2026-12-31', status: 'POSTED', reference: { module: 'cierre', operationId: '2026' } },
    { id: 'fuera', date: '2025-12-31', status: 'POSTED' },
    { id: 'borr', date: '2026-05-01', status: 'DRAFT' },
  ];
  const lines = [
    { entryId: 'v1', accountId: 'ventas', haber: 1000, centroCostoId: 'amb' },
    { entryId: 'v1', accountId: 'ventas', haber: 500, centroCostoId: 'rio' },
    { entryId: 'v1', accountId: 'ventas', haber: 200 },
    { entryId: 'v1', accountId: 'banco', debe: 1700 },
    { entryId: 'a1', accountId: 'arriendo', debe: 1200, centroCostoId: 'amb' },
    { entryId: 'a1', accountId: 'arriendo', debe: 800, centroCostoId: 'rio' },
    { entryId: 'a1', accountId: 'banco', haber: 2000 },
    { entryId: 'x', accountId: 'ventas', haber: 999, centroCostoId: 'amb' },
    { entryId: 'x-r', accountId: 'ventas', debe: 999, centroCostoId: 'amb' },
    { entryId: 'cierre', accountId: 'ventas', debe: 1700 },
    { entryId: 'cierre', accountId: 'arriendo', haber: 2000 },
    { entryId: 'cierre', accountId: 'util', debe: 300 },
    { entryId: 'fuera', accountId: 'ventas', haber: 50, centroCostoId: 'amb' },
    { entryId: 'borr', accountId: 'ventas', haber: 70, centroCostoId: 'rio' },
  ];
  const r = costCenterReport({ accounts, entries, lines, centers, from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(r.columns.map((c) => c.id), ['amb', 'rio', SIN_CENTRO], 'el centro inactivo sin movimientos no ocupa columna');
  const ventas = r.rows.find((x) => x.accountId === 'ventas')!;
  assert.deepEqual(ventas.byCenter, { amb: 1000, rio: 500, [SIN_CENTRO]: 200 });
  assert.equal(ventas.total, 1700);
  assert.deepEqual(r.totals.amb, { incomes: 1000, expenses: 1200, result: -200 });
  assert.deepEqual(r.totals.rio, { incomes: 500, expenses: 800, result: -300 });
  assert.deepEqual(r.totals.total, { incomes: 1700, expenses: 2000, result: -300 });
  const suma = r.totals.amb.result + r.totals.rio.result + r.totals[SIN_CENTRO].result;
  assert.equal(suma, r.totals.total.result, 'los centros suman el total');
});
