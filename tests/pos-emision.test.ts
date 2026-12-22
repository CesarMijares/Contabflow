import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalConsumerProblem, posSerie, saleTotals, ticketHtml } from '@/lib/pos-emision';

test('consumidor final: hasta 50,00 sí; desde 50,01 hay que identificar', () => {
  assert.equal(finalConsumerProblem('9999999999999', 50), null);
  assert.match(finalConsumerProblem('9999999999999', 50.01)!, /identificar al cliente/);
  assert.equal(finalConsumerProblem('1804567890', 316.83), null);
});

test('serie: sin punto propio comparte la de Facturas; con uno, lleva la suya por ambiente', () => {
  const firma = { codigo_establecimiento: '001', punto_emision: '001', secuencial_actual: 801, ambiente: 'pruebas' };
  assert.deepEqual(posSerie(firma, null), { propia: false, establecimiento: '001', punto: '001', clave: '001-001', ultimo: 801 });
  const pos = { punto_emision: '002', secuenciales_punto: { '001-002': { pruebas: 209, produccion: 5 } } };
  assert.equal(posSerie(firma, pos).ultimo, 209);
  assert.equal(posSerie({ ...firma, ambiente: 'produccion' }, pos).ultimo, 5);
  assert.equal(posSerie(firma, { punto_emision: '003', secuenciales_punto: pos.secuenciales_punto }).ultimo, 0);
});

test('totales por línea como la factura (venta POS de E3: 316,83)', () => {
  assert.deepEqual(
    saleTotals([{ cantidad: 2, precioUnitario: 89, ivaPorcentaje: 15 }, { cantidad: 5, precioUnitario: 19.5, ivaPorcentaje: 15 }]),
    { subtotal: 275.5, iva: 41.33, total: 316.83 }
  );
});

test('el ticket escapa los textos', () => {
  const html = ticketHtml({ empresa: '<b>X</b>', ruc: '1', numero: '1', fecha: '', cliente: '', identificacion: '', claveAcceso: '', pago: '', items: [{ nombre: '<script>', cantidad: 1.5, total: 1 }], subtotal: 1, iva: 0, total: 1, recibido: 5 });
  assert.ok(!html.includes('<script>') && !html.includes('<b>X'));
  assert.match(html, /1,5 ×/);
  assert.match(html, /Vuelto<\/td><td class="r">4,00/);
});
