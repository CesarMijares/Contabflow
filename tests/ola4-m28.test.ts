import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDisposal, type FixedAsset } from '../src/lib/fixed-assets';

const asset: FixedAsset = {
  id: 'a1', nombre: 'Computadora', categoria: 'computo', fechaUso: '2024-01-01',
  costo: 1000, residual: 0, vidaUtilMeses: 36, depAcumInicial: 100,
  cuentaActivoId: 'act', cuentaDepAcumId: 'dep', cuentaGastoId: 'gas',
};
const accounts = [
  { id: 'act', code: '1500', name: 'Equipo de cómputo' },
  { id: 'dep', code: '1590', name: 'Depreciación acumulada' },
  { id: 'caja', code: '1000', name: 'Efectivo' },
  { id: 'res', code: '4900', name: 'Otros ingresos' },
];
const cuadra = (lines: { debe: number; haber: number }[]) =>
  Math.abs(lines.reduce((s, l) => s + l.debe - l.haber, 0)) < 0.005;

test('M-28: venta con utilidad cuadra', () => {
  const r = buildDisposal(asset, 300, { valorVenta: 800, cuentaCobroId: 'caja', cuentaResultadoId: 'res' }, accounts);
  assert.ok(!('error' in r));
  assert.equal(r.valorLibros, 600);
  assert.equal(r.resultado, 200);
  assert.ok(cuadra(r.lines));
});

test('M-28: baja sin venta registra pérdida y cuadra; ya dado de baja se rechaza', () => {
  const r = buildDisposal(asset, 300, { valorVenta: 0, cuentaResultadoId: 'res' }, accounts);
  assert.ok(!('error' in r));
  assert.equal(r.resultado, -600);
  assert.ok(cuadra(r.lines));
  assert.ok('error' in buildDisposal({ ...asset, bajaDesde: '2026-12' }, 300, { valorVenta: 0, cuentaResultadoId: 'res' }, accounts));
  assert.ok('error' in buildDisposal(asset, 300, { valorVenta: 100, cuentaResultadoId: 'res' }, accounts));
});
