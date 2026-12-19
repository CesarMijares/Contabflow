/** Kardex por promedio ponderado (ítem 59): el ejemplo del prototipo p59 y los casos de borde. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDocCost,
  docCostTotal,
  entryAt,
  exitAt,
  exitAtAverage,
  kardexCsv,
  planMoves,
  reconciliation,
  returnCost,
  stateOf,
  suggestedInitialCost,
  valuationRow,
  type DocCost,
  type MoveOp,
} from '../src/lib/kardex';

const op = (o: Partial<MoveOp> & Pick<MoveOp, 'tipo' | 'cantidad'>): MoveOp => ({ fecha: '2026-12-01', documento: 'X', origen: { module: 't', id: '1' }, ...o });

test('ejemplo del prototipo: cemento de 40 a 165 sacos, $1.335,32 y costo de ventas $257,40', () => {
  const plan = planMoves({ id: 'cem', data: { nombre: 'Cemento', cantidad: 0, kardex_valor: 0 } }, [
    op({ tipo: 'saldo_inicial', cantidad: 40, costo: 7.8 }),
    op({ tipo: 'compra', cantidad: 100, costo: 8.1 }),
    op({ tipo: 'venta', cantidad: 25 }),
  ]);
  assert.deepEqual(plan.steps.map((s) => s.total), [312, 810, 200.36]);
  assert.equal(plan.steps[2].costo, 8.0143);
  const venta = plan.steps[2];
  const salio: DocCost = addDocCost({}, 'cem', venta);
  const dev = returnCost(salio.cem, undefined, 5)!;
  assert.deepEqual(dev, { cantidad: 5, costo: 8.0144, total: 40.07 });

  const resto = planMoves({ id: 'cem', data: { nombre: 'Cemento', ...plan.fields } }, [
    op({ tipo: 'devolucion_venta', cantidad: 5, costo: dev.costo, total: dev.total }),
    op({ tipo: 'compra', cantidad: 60, costo: 8.25 }),
    op({ tipo: 'ajuste_salida', cantidad: 3 }),
    op({ tipo: 'pos', cantidad: 12 }),
  ]);
  const saldos = resto.movements.map((m) => [m.saldo.cantidad, m.saldo.valor]);
  assert.deepEqual(saldos, [[120, 961.71], [180, 1456.71], [177, 1432.43], [165, 1335.32]]);
  assert.equal(resto.fields.costo_promedio, 8.0928);
  assert.equal(resto.movements[2].salida!.total, 24.28);
  // Costo de ventas: venta + POS - devolución.
  assert.equal(Math.round((200.36 + resto.movements[3].salida!.total - 40.07) * 100) / 100, 257.4);
});

test('al vaciarse, la salida se lleva todo el valor (sin centavos huérfanos)', () => {
  let s = entryAt(stateOf({ cantidad: 0 }), 3, 1).state; // 3,00
  s = entryAt(s, 3, 1.01).state; // 6 por 6,03 → 1,005
  const a = exitAtAverage(s, 5);
  const b = exitAtAverage(a.state, 1);
  assert.equal(Math.round((a.total + b.total) * 100) / 100, 6.03);
  assert.deepEqual(b.state, { cantidad: 0, valor: 0, costo: b.costo });
});

test('stock negativo: sale al último costo; la compra siguiente normaliza', () => {
  const s0 = entryAt(stateOf({}), 2, 2.1).state;
  const venta = exitAtAverage(s0, 6);
  assert.equal(venta.costo, 2.1);
  assert.equal(venta.state.cantidad, -4);
  assert.equal(venta.state.valor, -8.4);
  const compra = entryAt(venta.state, 10, 2.4);
  assert.equal(compra.state.cantidad, 6);
  assert.equal(compra.state.valor, 15.6);
  assert.equal(compra.state.costo, 2.6);
  assert.equal(valuationRow('x', { nombre: 'Clavos', cantidad: -4, kardex_valor: -8.4, costo_promedio: 2.1 }).estado, 'negativo');
});

test('anular una compra la saca a su costo; las cantidades deben ser positivas', () => {
  const s = entryAt(entryAt(stateOf({}), 10, 5).state, 10, 7).state; // 20 por 120
  const anula = exitAt(s, 10, 7);
  assert.deepEqual(anula.state, { cantidad: 10, valor: 50, costo: 5 });
  assert.throws(() => exitAtAverage(s, 0));
  assert.throws(() => entryAt(s, -1, 2));
});

test('estado desde el producto: usa el valor guardado; si no hay, existencia × costo', () => {
  assert.deepEqual(stateOf({ cantidad: 4, kardex_valor: 10, costo_promedio: 2.5 }), { cantidad: 4, valor: 10, costo: 2.5 });
  assert.deepEqual(stateOf({ cantidad: 4, precio_compra_unitario: 3 }), { cantidad: 4, valor: 12, costo: 3 });
});

test('devoluciones parciales: la última se lleva el resto exacto del costo', () => {
  const salio = { cantidad: 3, total: 10 };
  const d1 = returnCost(salio, undefined, 1)!;
  const d2 = returnCost(salio, { cantidad: 1, total: d1.total }, 2)!;
  assert.equal(Math.round((d1.total + d2.total) * 100) / 100, 10);
  assert.equal(returnCost(salio, { cantidad: 3, total: 10 }, 1), null, 'ya se devolvió todo');
  assert.equal(returnCost(undefined, undefined, 1), null);
  assert.equal(docCostTotal({ a: { cantidad: 1, total: 2.5 }, b: { cantidad: 2, total: 1.25 } }), 3.75);
});

test('costo inicial sugerido, cuadre y CSV', () => {
  assert.deepEqual(suggestedInitialCost({ ultimo_precio_compra: 9.35, ultima_compra_at: '2026-11-25T10:00' }), { costo: 9.35, origen: 'Última compra (2026-11-25)' });
  assert.equal(suggestedInitialCost({}).costo, null);
  assert.deepEqual(reconciliation(18452.3, 18467.8), { kardex: 18452.3, contable: 18467.8, diferencia: 15.5, cuadra: false });
  const plan = planMoves({ id: 'p', data: { nombre: '=Malo' } }, [op({ tipo: 'compra', cantidad: 2, costo: 1.5, documento: '=HYPERLINK("x")' })]);
  const csv = kardexCsv(plan.movements).split('\n');
  assert.ok(csv[0].startsWith('Fecha;Documento'));
  assert.ok(csv[1].includes(`"'=HYPERLINK(""x"")"`), csv[1]);
  assert.ok(csv[1].endsWith(';2;1,5000;3,00'));
});
