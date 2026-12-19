/** Cierre del ejercicio: asiento de cierre, revisiones previas y efecto en los estados financieros. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildClosingLines, computeYearClose, suggestEquityAccount, type CloseEntry, type CloseLine } from '../src/lib/fiscal-year-close';
import { computeFinancialStatements } from '../src/lib/financial-statements';

const accounts = [
  { id: 'banco', code: '1.1.1.02', name: 'Banco', type: 'ASSET', nature: 'DEBIT' },
  { id: 'cap', code: '3.1.01', name: 'Capital social', type: 'EQUITY', nature: 'CREDIT' },
  { id: 'util', code: '3.07.01', name: 'Utilidad del ejercicio', type: 'EQUITY', nature: 'CREDIT' },
  { id: 'perd', code: '3.07.02', name: 'Pérdida del ejercicio', type: 'EQUITY', nature: 'DEBIT' },
  { id: 'ventas', code: '4.1.01', name: 'Ventas de bienes', type: 'INCOME', nature: 'CREDIT' },
  { id: 'sueldos', code: '5.2.01', name: 'Sueldos y salarios', type: 'EXPENSE', nature: 'DEBIT' },
  { id: 'part', code: '5.2.10', name: '15% participación trabajadores', type: 'EXPENSE', nature: 'DEBIT' },
  { id: 'ir', code: '5.2.11', name: 'Impuesto a la renta', type: 'EXPENSE', nature: 'DEBIT' },
  { id: 'dep', code: '5.2.05', name: 'Depreciación', type: 'EXPENSE', nature: 'DEBIT' },
] as any[];

const L = (entryId: string, accountId: string, debe: number, haber: number): CloseLine & { id: string; accountCode: string; accountName: string } => ({
  id: `${entryId}-${accountId}`,
  entryId,
  accountId,
  accountCode: accounts.find((a) => a.id === accountId)!.code,
  accountName: accounts.find((a) => a.id === accountId)!.name,
  debe,
  haber,
});

function libros() {
  const entries: CloseEntry[] = [
    { id: 'cap', date: '2026-01-01', status: 'POSTED' },
    { id: 'v1', date: '2026-03-10', status: 'POSTED' },
    { id: 's1', date: '2026-06-30', status: 'POSTED' },
    { id: 'p1', date: '2026-12-31', status: 'POSTED' },
    { id: 'd1', date: '2026-12-31', status: 'POSTED' },
    { id: 'malo', date: '2026-05-01', status: 'REVERSED' },
    { id: 'malo-rev', date: '2026-05-02', status: 'POSTED', reference: { module: 'reversal', operationId: 'malo' } },
    { id: 'borr', date: '2027-02-01', status: 'DRAFT' },
  ];
  const lines = [
    L('cap', 'banco', 10000, 0), L('cap', 'cap', 0, 10000),
    L('v1', 'banco', 12000, 0), L('v1', 'ventas', 0, 12000),
    L('s1', 'sueldos', 6000, 0), L('s1', 'banco', 0, 6000),
    L('p1', 'part', 900, 0), L('p1', 'ir', 1275, 0), L('p1', 'banco', 0, 2175),
    L('d1', 'dep', 100, 0), L('d1', 'banco', 0, 100),
    // Venta registrada por error y revertida: no debe cambiar nada.
    L('malo', 'banco', 500, 0), L('malo', 'ventas', 0, 500),
    L('malo-rev', 'ventas', 500, 0), L('malo-rev', 'banco', 0, 500),
  ];
  return { entries, lines };
}

test('calcula el resultado del año y las revisiones previas', () => {
  const { entries, lines } = libros();
  const close = computeYearClose({ accounts, entries, lines, year: 2026 });
  assert.equal(close.incomes, 12000, 'el revertido y su reverso se anulan');
  assert.equal(close.expenses, 8275);
  assert.equal(close.netIncome, 3725);
  assert.equal(close.checks.drafts, 0, 'el borrador es de 2027');
  assert.equal(close.checks.trialDifference, 0);
  assert.equal(close.checks.laborShare, 900);
  assert.equal(close.checks.incomeTax, 1275);
  assert.equal(close.checks.decemberDepreciation, 100);
  assert.equal(close.checks.priorYearUnclosed, false);
  assert.equal(suggestEquityAccount(accounts, close.netIncome)?.id, 'util');
  assert.equal(suggestEquityAccount(accounts, -5)?.id, 'perd');
});

test('el asiento de cierre deja ingresos y gastos en cero y cuadra', () => {
  const { entries, lines } = libros();
  const close = computeYearClose({ accounts, entries, lines, year: 2026 });
  const built = buildClosingLines(close, accounts.find((a) => a.id === 'util'));
  assert.ok('lines' in built);
  const byAccount = Object.fromEntries(built.lines.map((l) => [l.accountId, [l.debe, l.haber]]));
  assert.deepEqual(byAccount.ventas, [12000, 0]);
  assert.deepEqual(byAccount.sueldos, [0, 6000]);
  assert.deepEqual(byAccount.util, [0, 3725]);
  const debe = built.lines.reduce((s, l) => s + l.debe, 0);
  const haber = built.lines.reduce((s, l) => s + l.haber, 0);
  assert.equal(Math.round(debe * 100), Math.round(haber * 100));
  assert.ok('error' in buildClosingLines(close, accounts.find((a) => a.id === 'banco')), 'solo patrimonio');
});

test('después del cierre: el Estado de Resultados no cambia y el balance sigue cuadrando', () => {
  const { entries, lines } = libros();
  const antes = computeFinancialStatements({ accounts, journalEntries: entries as any, journalLines: lines as any, reportDate: '2026-12-31' });
  const close = computeYearClose({ accounts, entries, lines, year: 2026 });
  const built = buildClosingLines(close, accounts.find((a) => a.id === 'util'));
  assert.ok('lines' in built);
  const cierre: CloseEntry = { id: 'cierre-2026', date: '2026-12-31', status: 'POSTED', reference: { module: 'cierre', operationId: '2026' } };
  const conCierre = { entries: [...entries, cierre], lines: [...lines, ...built.lines.map((l, i) => ({ ...l, id: `c${i}`, entryId: 'cierre-2026' }))] };
  const despues = computeFinancialStatements({ accounts, journalEntries: conCierre.entries as any, journalLines: conCierre.lines as any, reportDate: '2026-12-31' });

  assert.equal(antes.netIncome, 3725);
  assert.equal(despues.netIncome, 3725, 'el cierre no se descuenta del Estado de Resultados');
  assert.equal(despues.difference, 0);
  assert.equal(antes.totals.equity, despues.totals.equity, 'el patrimonio total es el mismo');
  const nombres = despues.sections.equity.map((r) => r.name);
  assert.ok(nombres.includes('Utilidad del ejercicio'), 'la utilidad está en su cuenta');
  assert.ok(!nombres.includes('Resultado del ejercicio'), 'y no se suma dos veces');

  // Ya cerrado, no se puede volver a cerrar; el año siguiente arranca en cero.
  const otra = computeYearClose({ accounts, entries: conCierre.entries, lines: conCierre.lines, year: 2026 });
  assert.equal(otra.activeClosing?.id, 'cierre-2026');
  const enero = computeFinancialStatements({ accounts, journalEntries: conCierre.entries as any, journalLines: conCierre.lines as any, reportDate: '2027-01-31' });
  assert.equal(enero.netIncome, 0);
  assert.equal(enero.difference, 0);
  assert.equal(enero.retainedEarnings, 0);

  // Revertir el cierre con la misma fecha deja todo como antes.
  const reverso: CloseEntry = { id: 'cierre-2026-reverso', date: '2026-12-31', status: 'POSTED', reference: { module: 'reversal', operationId: 'cierre-2026' } };
  const revertido = {
    entries: [...entries, { ...cierre, status: 'REVERSED' }, reverso],
    lines: [...conCierre.lines, ...built.lines.map((l, i) => ({ ...l, debe: l.haber, haber: l.debe, id: `r${i}`, entryId: 'cierre-2026-reverso' }))],
  };
  const tras = computeFinancialStatements({ accounts, journalEntries: revertido.entries as any, journalLines: revertido.lines as any, reportDate: '2026-12-31' });
  assert.equal(tras.netIncome, 3725);
  assert.equal(tras.difference, 0);
  assert.deepEqual(tras.sections.equity, antes.sections.equity);
  assert.equal(computeYearClose({ accounts, entries: revertido.entries, lines: revertido.lines, year: 2026 }).activeClosing, null);
});

test('un asiento revertido no se resta dos veces en los estados financieros', () => {
  const { entries, lines } = libros();
  const r = computeFinancialStatements({ accounts, journalEntries: entries as any, journalLines: lines as any, reportDate: '2026-12-31' });
  assert.equal(r.totals.incomes, 12000);
});
