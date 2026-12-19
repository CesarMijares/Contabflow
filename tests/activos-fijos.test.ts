/** Activos fijos: inicio de depreciación, monto mensual, tope, asiento del mes y validaciones. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assetStatus,
  buildDepreciationRun,
  categoryFromText,
  lastDayOfMonth,
  monthAmount,
  postedByAsset,
  sriWarning,
  startMonth,
  suggestAccounts,
  validateAsset,
  type DepreciationRun,
  type FixedAsset,
} from '../src/lib/fixed-assets';

const accounts = [
  { id: 'veh', code: '1.2.1.03', name: 'Vehículos', type: 'ASSET' },
  { id: 'davh', code: '1.2.2.03', name: 'Depreciación acumulada vehículos', type: 'ASSET' },
  { id: 'comp', code: '1.2.1.04', name: 'Equipo de computación', type: 'ASSET' },
  { id: 'dacp', code: '1.2.2.04', name: 'Depreciación acumulada equipo de computación', type: 'ASSET' },
  { id: 'gas', code: '5.2.05', name: 'Gasto depreciación', type: 'EXPENSE' },
];

const camioneta: FixedAsset = {
  id: 'c1', nombre: 'Camioneta', categoria: 'vehiculos', fechaUso: '2025-02-01', costo: 32000, residual: 3200, vidaUtilMeses: 60,
  depAcumInicial: 0, cuentaActivoId: 'veh', cuentaDepAcumId: 'davh', cuentaGastoId: 'gas',
};
const laptop: FixedAsset = {
  id: 'l1', nombre: 'Laptop', categoria: 'computo', fechaUso: '2026-03-15', costo: 1000, residual: 0, vidaUtilMeses: 36,
  depAcumInicial: 0, cuentaActivoId: 'comp', cuentaDepAcumId: 'dacp', cuentaGastoId: 'gas',
};

test('empieza el mismo mes si entra en uso el día 1; si no, el mes siguiente', () => {
  assert.equal(startMonth('2025-02-01'), '2025-02');
  assert.equal(startMonth('2026-03-15'), '2026-04');
  assert.equal(startMonth('2026-12-20'), '2027-01');
  assert.equal(lastDayOfMonth('2026-02'), '2026-02-28');
  assert.equal(lastDayOfMonth('2028-02'), '2028-02-29');
});

test('monto mensual, antes del inicio, tope y último mes con el saldo', () => {
  assert.equal(monthAmount(camioneta, '2025-02', 0), 480);
  assert.equal(monthAmount(laptop, '2026-03', 0), 0, 'aún no empieza');
  assert.equal(monthAmount(laptop, '2026-04', 0), 27.78);
  assert.equal(monthAmount(laptop, '2029-03', 27.78 * 35), 27.7, 'el último mes ajusta los centavos');
  assert.equal(monthAmount(laptop, '2029-04', 1000), 0, 'ya depreciado');
  assert.equal(monthAmount({ ...camioneta, bajaDesde: '2026-06' }, '2026-06', 0), 0, 'de baja no se deprecia');
  assert.equal(monthAmount({ ...camioneta, depAcumInicial: 28700 }, '2026-12', 0), 100, 'respeta lo depreciado antes');
});

test('un asiento por mes, agrupado por cuenta, sin repetir el mes', () => {
  const runs: DepreciationRun[] = [];
  const r = buildDepreciationRun([camioneta, laptop], runs, '2026-11', accounts);
  assert.ok('lines' in r);
  assert.equal(r.total, 507.78);
  assert.deepEqual(r.lines.map((l) => [l.accountCode, l.debe, l.haber]), [
    ['5.2.05', 507.78, 0],
    ['1.2.2.03', 0, 480],
    ['1.2.2.04', 0, 27.78],
  ]);
  const yaRegistrado: DepreciationRun[] = [{ month: '2026-11', entryId: 'depreciacion-2026-11', status: 'POSTED', items: r.items }];
  const otra = buildDepreciationRun([camioneta, laptop], yaRegistrado, '2026-11', accounts);
  assert.ok('error' in otra && /ya está registrada/.test(otra.error));
  const revertido: DepreciationRun[] = [{ ...yaRegistrado[0], status: 'REVERSED' }];
  assert.ok('lines' in buildDepreciationRun([camioneta, laptop], revertido, '2026-11', accounts), 'revertida se puede volver a generar');
  assert.deepEqual(Object.fromEntries(postedByAsset(yaRegistrado)), { c1: 480, l1: 27.78 });
  assert.deepEqual(assetStatus(camioneta, 480), { acumulada: 480, valorLibros: 31520, estado: 'depreciando' });
});

test('validaciones del activo y aviso del SRI', () => {
  const base = { ...camioneta } as any;
  assert.ok('asset' in validateAsset(base));
  assert.match((validateAsset({ ...base, residual: 32000 }) as any).error, /residual/);
  assert.match((validateAsset({ ...base, categoria: 'naves' }) as any).error, /Categoría/);
  assert.match((validateAsset({ ...base, depAcumInicial: 40000 }) as any).error, /acumulada/);
  assert.match((validateAsset({ ...base, cuentaGastoId: '' }) as any).error, /cuentas/);
  assert.equal(sriWarning('vehiculos', 60), null);
  assert.match(sriWarning('vehiculos', 36) ?? '', /20% anual/);
});

test('categorías desde texto y cuentas sugeridas por nombre', () => {
  assert.equal(categoryFromText('Vehículos'), 'vehiculos');
  assert.equal(categoryFromText('computo'), 'computo');
  assert.equal(categoryFromText('Equipo de cómputo y software'), 'computo');
  assert.equal(categoryFromText('naves'), null);
  assert.deepEqual(suggestAccounts('vehiculos', accounts), { cuentaActivoId: 'veh', cuentaDepAcumId: 'davh', cuentaGastoId: 'gas' });
  assert.deepEqual(suggestAccounts('computo', accounts), { cuentaActivoId: 'comp', cuentaDepAcumId: 'dacp', cuentaGastoId: 'gas' });
});
