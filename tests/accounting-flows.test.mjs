import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const numberValue = (value) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toCents = (value) => Math.round(numberValue(value) * 100);
const fromCents = (value) => value / 100;

const totals = (lines) =>
  lines.reduce(
    (sum, line) => ({
      debe: sum.debe + numberValue(line.debe),
      haber: sum.haber + numberValue(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

const reverseLines = (lines) =>
  lines.map((line) => ({
    ...line,
    debe: numberValue(line.haber),
    haber: numberValue(line.debe),
  }));

describe('accounting money helpers', () => {
  it('compares balances using cents to avoid decimal drift', () => {
    const total = 189.44;
    const paid = 189.439999999;

    assert.equal(toCents(paid), toCents(total));
    assert.equal(Math.max(fromCents(toCents(total) - toCents(paid)), 0), 0);
  });

  it('rejects payments greater than pending balance by cents', () => {
    const pending = 3.25;
    const payment = 3.26;

    assert.equal(toCents(payment) > toCents(pending), true);
  });
});

describe('journal entry reversals', () => {
  it('keeps payable payment entries balanced', () => {
    const paymentLines = [
      { accountId: 'cxp', debe: 25, haber: 0 },
      { accountId: 'bank', debe: 0, haber: 25 },
    ];

    assert.deepEqual(totals(paymentLines), { debe: 25, haber: 25 });
  });

  it('swaps debe and haber for reversal lines', () => {
    const original = [
      { accountId: 'cash', debe: 100, haber: 0 },
      { accountId: 'cxc', debe: 0, haber: 100 },
    ];

    const reversed = reverseLines(original);

    assert.deepEqual(reversed, [
      { accountId: 'cash', debe: 0, haber: 100 },
      { accountId: 'cxc', debe: 100, haber: 0 },
    ]);
    assert.deepEqual(totals(reversed), { debe: 100, haber: 100 });
  });
});
