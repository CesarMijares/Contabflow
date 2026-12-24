import test from 'node:test';
import assert from 'node:assert/strict';
import { buscarPorCodigo, claveCodigo, gtinValido, interpretarLectura, limpiarLectura, validarCodigoBarras } from '../src/lib/barcode';
import { code128Values } from '../src/lib/code128';
import { accessKeyCheckDigit } from '../src/lib/clave-acceso';

const base = '071220260118999010250012001001000000131123456781';
const CLAVE = base + accessKeyCheckDigit(base);

test('O-28: valida EAN-8, UPC-A, EAN-13 y GTIN-14 con ejemplos conocidos', () => {
  for (const ok of ['96385074', '036000291452', '4006381333931', '5901234123457', '10012345000017']) assert.ok(gtinValido(ok), ok);
  for (const malo of ['96385075', '4006381333930', '400638133393', 'ABC']) assert.equal(gtinValido(malo), false, malo);
  assert.equal(claveCodigo('036000291452'), claveCodigo('0036000291452'), 'UPC-A y EAN-13 con cero son el mismo');
});

test('O-28: distingue producto, factura y lectura dañada', () => {
  assert.equal(CLAVE.length, 49);
  assert.deepEqual(interpretarLectura(CLAVE), { tipo: 'factura', clave: CLAVE });
  assert.equal(interpretarLectura(CLAVE.slice(0, 48) + ((Number(CLAVE[48]) + 1) % 10)).tipo, 'error');
  assert.deepEqual(interpretarLectura(' 4006381333931\r'), { tipo: 'producto', codigo: '4006381333931' });
  assert.deepEqual(interpretarLectura('pan-01'), { tipo: 'producto', codigo: 'PAN-01' });
  assert.equal(interpretarLectura('').tipo, 'error');
  assert.equal(interpretarLectura('9'.repeat(30)).tipo, 'error');
  assert.ok(code128Values(CLAVE).length > 0, 'el RIDE imprime esa misma clave');
});

test('O-28: entiende GS1-128 y el QR GS1 Digital Link', () => {
  assert.equal(limpiarLectura(']C10104006381333931'), '4006381333931');
  assert.equal(limpiarLectura('(01)04006381333931(10)L5'), '4006381333931');
  assert.equal(limpiarLectura('https://id.gs1.org/01/04006381333931/10/L5'), '4006381333931');
  assert.equal(limpiarLectura(CLAVE), CLAVE);
});

test('O-28: encuentra el producto o su presentación y no adivina si hay dos', () => {
  const agua = { id: 'a', codigo_principal: 'JAM-500', codigo_barras: '4006381333931', presentaciones: [{ id: 'c', nombre: 'Caja de 12', factor: 12, precio: 10, codigo_barras: '10012345000017' }] };
  const otro = { id: 'b', codigo_principal: '96385074', codigo_barras: '' };
  const h = (c: string) => buscarPorCodigo([agua, otro], c) as any;
  assert.deepEqual([h('4006381333931').producto.id, h('4006381333931').presentacion], ['a', null]);
  assert.equal(h('10012345000017').presentacion.id, 'c');
  assert.equal(h('jam-500').producto.id, 'a');
  assert.equal(h('96385074').producto.id, 'b', 'también por el código principal');
  assert.equal(h('5901234123457'), null);
  assert.equal(buscarPorCodigo([agua, { ...otro, codigo_barras: '4006381333931' }], '4006381333931'), 'varios');
});

test('O-28: la ficha acepta códigos propios y rechaza un EAN mal escrito', () => {
  assert.deepEqual(validarCodigoBarras(''), { codigo: '' });
  assert.deepEqual(validarCodigoBarras('lote-7'), { codigo: 'LOTE-7' });
  assert.ok('error' in validarCodigoBarras('4006381333932'));
  assert.ok('error' in validarCodigoBarras(CLAVE), 'una clave de factura no es un producto');
});
