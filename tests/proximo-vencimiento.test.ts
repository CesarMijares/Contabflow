import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proximoVencimiento } from '../src/lib/proximo-vencimiento';

test('siguiente vencimiento mensual para la pantalla de entrada', () => {
  assert.deepEqual(proximoVencimiento('2026-12-22'), { fecha: '2026-12-22', dias: 0, digitos: [7] });
  // El 26-dic es sábado: pasa al lunes 28, junto con el dígito 0.
  assert.deepEqual(proximoVencimiento('2026-12-25'), { fecha: '2026-12-28', dias: 3, digitos: [9, 0] });
  // Pasado el último del mes, salta al siguiente, también con cambio de año.
  assert.equal(proximoVencimiento('2026-12-29').fecha, '2027-01-11');
});
