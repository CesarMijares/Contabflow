/** Conciliación bancaria: columnas, lectura del estado de cuenta, emparejamiento y diferencia. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  autoMatch,
  detectColumns,
  mappingProblem,
  pairIsValid,
  parseBankDate,
  parseStatement,
  statementClosingBalance,
  suggestCounterAccount,
  summarize,
  type BookMovement,
} from '../src/lib/bank-reconciliation';

test('reconoce columnas típicas de bancos ecuatorianos', () => {
  assert.deepEqual(detectColumns(['Fecha', 'Concepto', 'Documento', 'Débito', 'Crédito', 'Saldo']), {
    fecha: 'Fecha',
    concepto: 'Concepto',
    documento: 'Documento',
    debito: 'Débito',
    credito: 'Crédito',
    saldo: 'Saldo',
  });
  const otro = detectColumns(['Fecha Movimiento', 'Descripción', 'Valor', 'Saldo Disponible']);
  assert.equal(otro.fecha, 'Fecha Movimiento');
  assert.equal(otro.concepto, 'Descripción');
  assert.equal(otro.monto, 'Valor');
  assert.equal(otro.saldo, 'Saldo Disponible');
  assert.match(mappingProblem({ concepto: 'x' }) ?? '', /fecha/);
  assert.equal(mappingProblem(otro), null);
});

test('fechas y montos en varios formatos; ignora títulos y totales sin fecha', () => {
  assert.equal(parseBankDate('03/11/2026'), '2026-11-03');
  assert.equal(parseBankDate('2026-11-03'), '2026-11-03');
  assert.equal(parseBankDate(new Date('2026-11-03T00:00:00Z')), '2026-11-03');
  assert.equal(parseBankDate('Total'), null);
  const { movements, errors } = parseStatement(
    [
      { Fecha: 'ESTADO DE CUENTA', Concepto: '', Débito: '', Crédito: '', Saldo: '' },
      { Fecha: '03/11/2026', Concepto: 'Transf. recibida', Débito: '', Crédito: '1.250,00', Saldo: '19.000,00' },
      { Fecha: '10/11/2026', Concepto: 'Pago SRI 104', Débito: '3.118,40', Crédito: '', Saldo: '15.881,60' },
      { Fecha: '30/11/2026', Concepto: 'Comisión mantenimiento cuenta', Débito: '4,50', Crédito: '', Saldo: '15.877,10' },
      { Fecha: 'xx', Concepto: 'roto', Débito: '9', Crédito: '', Saldo: '' },
    ],
    detectColumns(['Fecha', 'Concepto', 'Débito', 'Crédito', 'Saldo'])
  );
  assert.deepEqual(movements.map((m) => [m.row, m.date, m.amount]), [
    [3, '2026-11-03', 1250],
    [4, '2026-11-10', -3118.4],
    [5, '2026-11-30', -4.5],
  ]);
  assert.deepEqual(errors, ['Fila 6: fecha no reconocida.']);
  assert.equal(statementClosingBalance(movements), 15877.1);
  assert.equal(statementClosingBalance([...movements].reverse()), 15877.1, 'listado del más reciente al más antiguo');
});

const bank = [
  { row: 2, date: '2026-11-03', concept: 'Transf. recibida', document: '', amount: 1250, balance: null },
  { row: 3, date: '2026-11-10', concept: 'Pago SRI 104', document: '', amount: -3118.4, balance: null },
  { row: 4, date: '2026-11-12', concept: 'Depósito efectivo', document: '', amount: 480, balance: null },
  { row: 5, date: '2026-11-30', concept: 'Comisión mantenimiento cuenta', document: '', amount: -4.5, balance: null },
  { row: 6, date: '2026-11-20', concept: 'Depósito', document: '', amount: 300, balance: null },
];
const book: BookMovement[] = [
  { lineId: 'a', entryId: 'e1', date: '2026-11-03', description: 'Cobro factura 231', amount: 1250 },
  { lineId: 'b', entryId: 'e2', date: '2026-11-10', description: 'Pago IVA octubre', amount: -3118.4 },
  { lineId: 'c', entryId: 'e3', date: '2026-11-11', description: 'Cobro factura 240', amount: 480 },
  { lineId: 'd', entryId: 'e4', date: '2026-11-30', description: 'Cheque 452', amount: -850 },
  { lineId: 'f', entryId: 'e5', date: '2026-11-12', description: 'Depósito cliente', amount: 300 },
];

test('empareja por monto y fecha cercana; más lejos queda como sugerencia', () => {
  const { pairs, suggestions } = autoMatch(bank, book);
  assert.deepEqual(pairs.map((p) => [p.bankRow, p.lineIds[0]]), [
    [2, 'a'],
    [3, 'b'],
    [4, 'c'],
  ]);
  assert.deepEqual(suggestions.map((p) => [p.bankRow, p.lineIds[0]]), [[6, 'f']], '8 días de diferencia: no automático');
  assert.ok(pairIsValid({ bankRow: 6, lineIds: ['f'], kind: 'manual' }, bank, book));
  assert.ok(!pairIsValid({ bankRow: 6, lineIds: ['a'], kind: 'manual' }, bank, book), 'montos distintos');
});

test('diferencia sin explicar = banco + en tránsito − libros, y queda en cero al explicar todo', () => {
  const { pairs, suggestions } = autoMatch(bank, book);
  const libros = 10000;
  const banco = 10000 + 850 - 4.5; // el cheque aún no se cobra; la comisión no está en libros
  const r = summarize({ bank, book, pairs: [...pairs, ...suggestions], bankBalance: banco, bookBalance: libros });
  assert.deepEqual(r.bankOnly.map((m) => m.row), [5]);
  assert.deepEqual(r.bookOnly.map((l) => l.lineId), ['d']);
  assert.equal(r.inTransit, -850);
  assert.equal(r.unexplained, -4.5);
  assert.equal(r.residual, 0, 'la comisión explica toda la diferencia');
  // Con el asiento de la comisión en libros, cuadra.
  const conComision = [...book, { lineId: 'g', entryId: 'e6', date: '2026-11-30', description: 'Comisión', amount: -4.5 }];
  const auto = autoMatch(bank, conComision);
  const r2 = summarize({ bank, book: conComision, pairs: [...auto.pairs, ...auto.suggestions], bankBalance: banco, bookBalance: libros - 4.5 });
  assert.equal(r2.bankOnly.length, 0);
  assert.equal(r2.unexplained, 0);
});

test('sugiere gastos bancarios para comisiones', () => {
  const cuentas = [
    { id: 'gb', name: 'Gastos bancarios', type: 'EXPENSE' },
    { id: 'int', name: 'Intereses ganados', type: 'INCOME' },
  ];
  assert.equal(suggestCounterAccount('Comisión mantenimiento cuenta', -4.5, cuentas), 'gb');
  assert.equal(suggestCounterAccount('Intereses del mes', 2.1, cuentas), 'int');
  assert.equal(suggestCounterAccount('Depósito', 100, cuentas), '');
});
