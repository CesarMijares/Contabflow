import test from 'node:test';
import assert from 'node:assert/strict';
import { diaDelDiario, moduloDelAsiento, textoBuscableDelAsiento } from '../src/lib/libro-diario';
import { matchScore } from '../src/lib/navigation';

const a = (status: string, debe: number, haber = debe, module = 'purchases') => ({
  id: 'x1', status, date: '2026-12-07', ref: { module, operationId: 'op9' }, totals: { debe, haber },
});

test('O-27: el resumen de la fecha avisa borradores y descuadres aunque esté cerrada', () => {
  assert.deepEqual(diaDelDiario([a('POSTED', 1150), a('POSTED', 250), a('REVERSED', 900), a('DRAFT', 40)]), {
    cantidad: 4, borradores: 1, descuadrados: 0, total: 2300,
  });
  assert.equal(diaDelDiario([a('POSTED', 100, 99.99)]).descuadrados, 1);
  assert.equal(diaDelDiario([a('POSTED', 0.1), a('POSTED', 0.2)]).total, 0.3);
});

test('O-27: el origen se lee en español y se puede buscar sin tildes', () => {
  assert.equal(moduloDelAsiento('accounts_payable_payment'), 'Pago a proveedor');
  assert.equal(moduloDelAsiento('notasCredito'), 'Nota de crédito');
  assert.equal(moduloDelAsiento(null), 'Manual');
  assert.equal(moduloDelAsiento('otro_modulo'), 'Otro modulo');
  assert.ok(matchScore('Retención 302 a Luis Ortega', textoBuscableDelAsiento(a('POSTED', 1)), 'ortega retencion') > 0);
  assert.ok(matchScore('Arriendo', textoBuscableDelAsiento(a('POSTED', 1)), 'op9') > 0);
});
