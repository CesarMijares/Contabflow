/** H-24: el Resumen llamaba «ingresos» a todo el haber. Caso real de E4: una compra y su pago, sin ventas. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthlyResults } from '../src/lib/monthly-results';

const cuentas = [
  { id: 'inv', code: '1.1.03.02', type: 'ASSET' },
  { id: 'ban', code: '1.1.01.02', type: 'ASSET' },
  { id: 'cxp', code: '2.1.01.01', type: 'LIABILITY' },
  { id: 'ven', code: '4.1.01.02', type: 'INCOME' },
  { id: 'gas', code: '5.2.02.03', type: 'EXPENSE' },
];
const l = (entryId: string, accountId: string, debe: number, haber: number) => ({ entryId, accountId, debe, haber });

test('una compra de inventario y su pago no son ingresos ni gastos', () => {
  const r = monthlyResults(cuentas, [{ id: 'a', date: '2026-12-03' }, { id: 'b', date: '2026-12-03' }], [l('a', 'inv', 1440, 0), l('a', 'cxp', 0, 1440), l('b', 'cxp', 1440, 0), l('b', 'ban', 0, 1440)]);
  assert.equal(r.get('2026-12'), undefined);
});

test('ventas y gastos netos por mes; sin borradores ni cierre; el reverso resta', () => {
  const r = monthlyResults(
    cuentas,
    [
      { id: 'v', date: '2026-12-03', status: 'REVERSED' },
      { id: 'rv', date: '2026-12-04', status: 'POSTED', reference: { module: 'reversal', operationId: 'v' } },
      { id: 'v2', date: '2026-12-05', status: 'POSTED' },
      { id: 'd', date: '2026-12-05', status: 'DRAFT' },
      { id: 'c', date: '2026-12-31', status: 'POSTED', reference: { module: 'cierre' } },
      { id: 'n', date: '2026-11-05', status: 'POSTED' },
    ],
    [l('v', 'ven', 0, 100), l('rv', 'ven', 100, 0), l('v2', 'ven', 0, 0.3), l('v2', 'gas', 0.1, 0), l('d', 'ven', 0, 999), l('c', 'ven', 500, 0), l('n', 'gas', 40, 0)]
  );
  assert.deepEqual(r.get('2026-12'), { incomeCents: 30, expensesCents: 10 });
  assert.deepEqual(r.get('2026-11'), { incomeCents: 0, expensesCents: 4000 });
});
