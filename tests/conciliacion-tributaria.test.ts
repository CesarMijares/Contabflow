/** Conciliación tributaria (ítem 64): cálculo puro con las cifras del prototipo p64. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NATURAL_PERSON_TABLES,
  assetBalancesAt,
  bookFigures,
  buildProvisionLines,
  computeReconciliation,
  defaultInputs,
  naturalPersonTax,
  naturalTableFor,
  sanitizeInputs,
  suggestProvisionAccounts,
  type BookFigures,
} from '../src/lib/tax-reconciliation';

const accounts = [
  { id: 'ban', code: '1100', name: 'Bancos', type: 'ASSET' },
  { id: 'ret', code: '1.1.4.05', name: 'Retenciones IR por cobrar', type: 'ASSET' },
  { id: 'ant', code: '1.1.4.06', name: 'Anticipo impuesto a la renta', type: 'ASSET' },
  { id: 'ptp', code: '2.1.5.01', name: 'Participación trabajadores por pagar', type: 'LIABILITY' },
  { id: 'irp', code: '2.1.4.03', name: 'Impuesto a la renta por pagar', type: 'LIABILITY' },
  { id: 'pat', code: '3100', name: 'Resultados acumulados', type: 'EQUITY' },
  { id: 'ven', code: '4100', name: 'Ventas', type: 'INCOME' },
  { id: 'arr', code: '5300', name: 'Arriendo del local', type: 'EXPENSE' },
  { id: 'gpt', code: '5.2.10', name: '15% Participación trabajadores', type: 'EXPENSE' },
  { id: 'gir', code: '5.2.11', name: 'Impuesto a la renta', type: 'EXPENSE' },
];

const prototipo: BookFigures = {
  incomes: 121250,
  expenses: 103116,
  accountingProfit: 18134,
  recordedLaborShare: 0,
  recordedIncomeTax: 0,
  withholdingsBalance: 1820.4,
  advancesBalance: 0,
};

test('sociedad: reproduce el prototipo (15% 2.720,10 · IR 4.153,48 · a pagar 2.333,08)', () => {
  const inputs = { ...defaultInputs('sociedad'), nonDeductibles: [{ concept: 'Multas SRI', amount: 300 }, { concept: 'Sin factura', amount: 900 }] };
  const r = computeReconciliation(2026, prototipo, inputs);
  assert.equal(r.laborShare, 2720.1);
  assert.equal(r.nonDeductibles, 1200);
  assert.equal(r.taxableIncome, 16613.9);
  assert.equal(r.incomeTax, 4153.48);
  assert.equal(r.withholdings, 1820.4);
  assert.equal(r.payable, 2333.08);
  assert.equal(r.effectiveRate, 22.9); // 4.153,48 / 18.134
});

test('persona natural con la tabla 2026: 167 + 10% del excedente sobre 15.549', () => {
  const inputs = { ...defaultInputs('natural'), nonDeductibles: [{ concept: 'Multas', amount: 1200 }] };
  const r = computeReconciliation(2026, prototipo, inputs);
  assert.equal(r.taxBase, 16613.9);
  assert.equal(r.bracket?.from, 15549);
  assert.equal(r.incomeTax, 273.49);
  assert.equal(r.tableYear, 2026);
  assert.equal(r.payable, round(273.49 - 1820.4), 'retenciones mayores: saldo a favor');
});

const round = (n: number) => Math.round(n * 100) / 100;

test('tabla progresiva: tramos 0%, límite exacto y último tramo', () => {
  const t = NATURAL_PERSON_TABLES[2026];
  assert.equal(naturalPersonTax(12208, t).tax, 0);
  assert.equal(naturalPersonTax(15549, t).tax, round((15549 - 12208) * 0.05)); // 167,05: el tramo siguiente arranca en 167
  assert.equal(naturalPersonTax(120000, t).tax, round(24572 + (120000 - 109956) * 0.37));
  const fallback = naturalTableFor(2027);
  assert.equal(fallback.tableYear, 2026);
  assert.equal(fallback.exact, false);
});

test('sin trabajadores no hay participación; pérdida contable no tiene impuesto', () => {
  const sin = computeReconciliation(2026, prototipo, { ...defaultInputs('sociedad'), hasWorkers: false });
  assert.equal(sin.laborShare, 0);
  assert.equal(sin.incomeTax, round(18134 * 0.25));
  const perdida = computeReconciliation(2026, { ...prototipo, expenses: 130000, accountingProfit: -8750 }, defaultInputs('sociedad'));
  assert.equal(perdida.laborShare, 0);
  assert.equal(perdida.incomeTax, 0);
  assert.ok(perdida.taxableIncome < 0);
  assert.ok(perdida.warnings.some((w) => /Pérdida tributaria/.test(w)));
});

test('amortización de pérdidas tope 25% y participación atribuible a exentos', () => {
  const r = computeReconciliation(2026, prototipo, {
    ...defaultInputs('sociedad'),
    exemptIncome: 1000,
    exemptExpenses: 200,
    lossCarryforward: 100000,
  });
  assert.equal(r.laborShareOnExempt, 120); // 15% de (1.000 − 200)
  const antes = 18134 - 2720.1 - 1000 + 200 + 120;
  assert.equal(r.lossCarryforwardCap, round(antes * 0.25));
  assert.equal(r.lossCarryforward, r.lossCarryforwardCap);
  assert.equal(r.taxableIncome, round(antes - r.lossCarryforwardCap));
  assert.ok(r.warnings.some((w) => /se limitó/.test(w)));
});

test('sanitizeInputs descarta negativos, conceptos vacíos y tarifas absurdas', () => {
  const s = sanitizeInputs(
    { taxpayer: 'otro', companyRate: 300, exemptIncome: -5, nonDeductibles: [{ concept: '', amount: 10 }, { concept: 'Multa', amount: '50' }], withholdings: '' },
    'natural'
  );
  assert.equal(s.taxpayer, 'natural');
  assert.equal(s.companyRate, 50);
  assert.equal(s.exemptIncome, 0);
  assert.deepEqual(s.nonDeductibles, [{ concept: 'Multa', amount: 50 }]);
  assert.equal(s.withholdings, null);
});

test('libros: excluye participación, impuesto, cierre y la propia provisión del saldo de retenciones', () => {
  const entries = [
    { id: 'v', date: '2026-03-01', status: 'POSTED', reference: { module: 'manual' } },
    { id: 'g', date: '2026-04-01', status: 'POSTED', reference: { module: 'manual' } },
    { id: 'r', date: '2026-05-01', status: 'POSTED', reference: { module: 'manual' } },
    { id: 'provision-ir-2026', date: '2026-12-31', status: 'POSTED', reference: { module: 'conciliacion-tributaria', operationId: '2026' } },
    { id: 'cierre-2026', date: '2026-12-31', status: 'POSTED', reference: { module: 'cierre', operationId: '2026' } },
  ];
  const lines = [
    { entryId: 'v', accountId: 'ban', debe: 1000, haber: 0 },
    { entryId: 'v', accountId: 'ven', debe: 0, haber: 1000 },
    { entryId: 'g', accountId: 'arr', debe: 400, haber: 0 },
    { entryId: 'g', accountId: 'ban', debe: 0, haber: 400 },
    { entryId: 'r', accountId: 'ret', debe: 20, haber: 0 },
    { entryId: 'r', accountId: 'ban', debe: 0, haber: 20 },
    { entryId: 'provision-ir-2026', accountId: 'gpt', debe: 90, haber: 0 },
    { entryId: 'provision-ir-2026', accountId: 'ptp', debe: 0, haber: 90 },
    { entryId: 'provision-ir-2026', accountId: 'gir', debe: 127.5, haber: 0 },
    { entryId: 'provision-ir-2026', accountId: 'ret', debe: 0, haber: 20 },
    { entryId: 'provision-ir-2026', accountId: 'irp', debe: 0, haber: 107.5 },
    { entryId: 'cierre-2026', accountId: 'ven', debe: 1000, haber: 0 },
    { entryId: 'cierre-2026', accountId: 'arr', debe: 0, haber: 400 },
  ];
  const b = bookFigures({ accounts, entries, lines, year: 2026, withholdingsAccountId: 'ret' });
  assert.equal(b.incomes, 1000);
  assert.equal(b.expenses, 400);
  assert.equal(b.accountingProfit, 600);
  assert.equal(b.recordedLaborShare, 90);
  assert.equal(b.recordedIncomeTax, 127.5);
  assert.equal(b.withholdingsBalance, 20, 'la provisión no se descuenta a sí misma');
  assert.equal(assetBalancesAt(accounts, entries, lines, 2026).ret, 20);
});

test('asiento de provisión: cuadra, compensa retenciones hasta el impuesto y el resto va al pasivo', () => {
  const chosen = suggestProvisionAccounts(accounts);
  assert.deepEqual(chosen, { laborExpense: 'gpt', laborPayable: 'ptp', taxExpense: 'gir', taxPayable: 'irp', withholdings: 'ret', advances: 'ant' });
  const r = computeReconciliation(2026, prototipo, { ...defaultInputs('sociedad'), nonDeductibles: [{ concept: 'x', amount: 1200 }] });
  const built = buildProvisionLines(r, accounts, chosen);
  assert.ok('lines' in built);
  const debe = built.lines.reduce((s, l) => s + l.debe, 0);
  const haber = built.lines.reduce((s, l) => s + l.haber, 0);
  assert.equal(round(debe), 6873.58);
  assert.equal(round(haber), 6873.58);
  assert.equal(built.lines.find((l) => l.accountId === 'ret')?.haber, 1820.4);
  assert.equal(built.lines.find((l) => l.accountId === 'irp')?.haber, 2333.08);

  // Saldo a favor: las retenciones solo se compensan hasta el impuesto; no hay pasivo de IR.
  const favor = computeReconciliation(2026, prototipo, { ...defaultInputs('natural') });
  const b2 = buildProvisionLines(favor, accounts, chosen);
  assert.ok('lines' in b2);
  assert.equal(b2.lines.find((l) => l.accountId === 'ret')?.haber, favor.incomeTax);
  assert.equal(b2.lines.find((l) => l.accountId === 'irp'), undefined);
});

test('asiento de provisión: avisa si falta una cuenta o es del tipo equivocado', () => {
  const r = computeReconciliation(2026, prototipo, defaultInputs('sociedad'));
  const chosen = { ...suggestProvisionAccounts(accounts), laborPayable: '' };
  const sinCuenta = buildProvisionLines(r, accounts, chosen);
  assert.ok('error' in sinCuenta && /participación de trabajadores por pagar/.test(sinCuenta.error));
  const tipo = buildProvisionLines(r, accounts, { ...suggestProvisionAccounts(accounts), taxPayable: 'ban' });
  assert.ok('error' in tipo && /1100/.test(tipo.error));
});
