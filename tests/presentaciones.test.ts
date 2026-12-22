import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertWithinInvoiceQuantities, normalizeGuideItems } from '../src/lib/delivery-guide';
import { baseQuantity, linePresentation, matchInvoicePresentation, presentationLabel, reviewPresentaciones } from '../src/lib/presentations';

const previa = { id: 's', nombre: 'Saco de 25 kg', factor: 25, precio: 27 };
const revisar = (raw: unknown, previas = [previa]) => reviewPresentaciones(raw, previas, 'kilogramos', () => 'nuevo');

test('valida nombre, contenido y precio', () => {
  assert.deepEqual(revisar([{ nombre: ' Funda ', factor: '0.5', precio: '1' }]), { presentaciones: [{ id: 'nuevo', nombre: 'Funda', factor: 0.5, precio: 1 }] });
  for (const malo of [
    [{ nombre: '', factor: 2, precio: 1 }],
    [{ nombre: 'Kilogramos', factor: 2, precio: 1 }],
    [{ nombre: 'Caja', factor: 1, precio: 1 }],
    [{ nombre: 'Caja', factor: 0, precio: 1 }],
    [{ nombre: 'Caja', factor: 'x', precio: 1 }],
    [{ nombre: 'Caja', factor: 2, precio: -1 }],
    [previa, { nombre: 'SACO de 25 kg', factor: 30, precio: 1 }],
    [{ ...previa, factor: 26 }],
  ]) assert.ok('error' in revisar(malo), JSON.stringify(malo));
  assert.ok('presentaciones' in revisar([{ ...previa, nombre: 'Saco grande', precio: 30 }]));
});

test('cantidad en unidad base y etiqueta', () => {
  assert.equal(baseQuantity({ cantidad: 3, factor: 25 }), 75);
  assert.equal(baseQuantity({ cantidad: 3 }), 3);
  assert.equal(baseQuantity({ cantidad: 0.1, factor: 3 }), 0.3);
  assert.equal(presentationLabel('Arroz extra', 'Saco de 25 kg'), 'Arroz extra, saco de 25 kg');
  assert.deepEqual(linePresentation({ presentaciones: [previa] }, ''), {});
  assert.equal(linePresentation({ presentaciones: [previa] }, 'x'), null);
});

test('la devolución usa el factor de la factura, no el que manda el navegador', () => {
  const factura = [{ productoId: 'p', presentacionId: 's', presentacion: 'Saco', factor: 25 }];
  const r = matchInvoicePresentation([{ productoId: 'p', cantidad: 1, factor: 900 }], factura);
  assert.ok('lines' in r);
  assert.equal(r.lines[0].factor, 25);
  assert.ok('error' in matchInvoicePresentation([{ productoId: 'p' }], [...factura, { productoId: 'p' }]));
});

test('guía de remisión: los sacos y los kilos facturados no se suman entre sí', () => {
  const factura = { numero: '1', items: [{ productoId: 'p', presentacionId: 's', cantidad: 3, descripcion: 'Arroz, saco' }, { productoId: 'p', cantidad: 5, descripcion: 'Arroz' }] };
  const linea = (cantidad: number, presentacionId = 's') => normalizeGuideItems([{ productoId: 'p', presentacionId, codigo: 'ARR', descripcion: 'Arroz', cantidad }]);
  assertWithinInvoiceQuantities(factura, linea(3), new Map());
  assertWithinInvoiceQuantities(factura, linea(5, ''), new Map());
  assert.throws(() => assertWithinInvoiceQuantities(factura, linea(4), new Map()), /quedan 3 sin guía/);
});
