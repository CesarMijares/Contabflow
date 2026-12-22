/** Numeración inicial de comprobantes (H-07). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numeroComprobante, planearSecuenciales, secuencialesDe, validarUltimoEmitido } from '../src/lib/secuenciales';

test('lee cada ambiente; la factura activa toma el mayor entre los dos campos', () => {
  const firma = { ambiente: 'pruebas', secuencial_actual: 131, secuencial_por_ambiente: { pruebas: 130, produccion: 7 }, secuencial_ret_por_ambiente: { pruebas: 1 } };
  assert.equal(secuencialesDe(firma, 'pruebas').factura, 131);
  assert.equal(secuencialesDe(firma, 'produccion').factura, 7);
  assert.equal(secuencialesDe(firma, 'pruebas').retencion, 1);
  assert.equal(secuencialesDe(null, 'pruebas').guia_remision, 0);
});

test('no baja, no acepta texto y deja un próximo número posible', () => {
  assert.match(validarUltimoEmitido('120', 131).error!, /No puede bajar de 131/);
  assert.match(validarUltimoEmitido('12a', 0).error!, /Solo números/);
  assert.match(validarUltimoEmitido('-1', 0).error!, /Solo números/);
  assert.match(validarUltimoEmitido('999999999', 0).error!, /último número posible/);
  assert.deepEqual(validarUltimoEmitido('', 5), { numero: 5 });
});

test('solo planea lo que cambió', () => {
  const usados = secuencialesDe({ secuencial_actual: 131, secuencial_ret_por_ambiente: { pruebas: 1 } }, 'pruebas');
  const plan = planearSecuenciales(usados, { factura: 131, retencion: '300', inventado: 9 });
  assert.deepEqual(plan.cambios.map((c) => [c.key, c.de, c.a]), [['retencion', 1, 300]]);
  assert.equal(numeroComprobante('001', '001', 301), '001-001-000000301');
});
