import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastPurchasePrices } from '../src/lib/purchase-prices';

test('H-19: el último costo ignora compras anuladas y va en la unidad base', () => {
  const compras = [
    { proveedorId: 'a', fecha: '2026-12-01', estado: 'Anulada', items: [{ productoId: 'det', precioCompra: 3.1 }] },
    { proveedorId: 'a', fecha: '2026-12-01', estado: 'Registrada', items: [{ productoId: 'det', precioCompra: 9.2 }, { productoId: 'arr', precioCompra: 22.5, factor: 25 }] },
    { proveedorId: 'b', fecha: '2026-11-01', items: [{ productoId: 'det', precioCompra: 8 }] },
  ];
  assert.deepEqual(lastPurchasePrices(compras).get('det'), { precio: 9.2, fecha: '2026-12-01' });
  assert.equal(lastPurchasePrices(compras).get('arr')!.precio, 0.9);
  assert.equal(lastPurchasePrices(compras, 'b').get('det')!.precio, 8);
});
