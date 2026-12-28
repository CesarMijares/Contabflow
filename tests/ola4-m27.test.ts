import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conceptRuleKey, detectBankProfile, detectColumns, parseStatement } from '../src/lib/bank-reconciliation';

test('M-27: reconoce banco y columnas típicas ecuatorianas', () => {
  assert.equal(detectBankProfile(['Fecha', 'Concepto'], 'estado-pichincha-marzo.xlsx'), 'Banco Pichincha');
  assert.equal(detectBankProfile(['Fecha'], 'movimientos-guayaquil.csv'), 'Banco Guayaquil');
  const m = detectColumns(['Fecha Movimiento', 'Descripción', 'Nro. Documento', 'Débitos', 'Créditos', 'Saldo Disponible']);
  assert.equal(m.fecha, 'Fecha Movimiento');
  assert.equal(m.debito, 'Débitos');
  assert.equal(m.saldo, 'Saldo Disponible');
});

test('M-27: monto sin signo con columna Tipo D/C aplica el signo', () => {
  const rows = [
    { Fecha: '01/03/2026', Detalle: 'Comisión', Valor: '5.00', Tipo: 'D', Saldo: '995.00' },
    { Fecha: '02/03/2026', Detalle: 'Depósito', Valor: '100.00', Tipo: 'C', Saldo: '1095.00' },
  ];
  const { movements, errors } = parseStatement(rows, detectColumns(Object.keys(rows[0])));
  assert.deepEqual(errors, []);
  assert.deepEqual(movements.map((x) => x.amount), [-5, 100]);
  assert.equal(conceptRuleKey('COMISIÓN MANTENIMIENTO 12345'), conceptRuleKey('Comisión mantenimiento 999'));
});
