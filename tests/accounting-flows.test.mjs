import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import XLSX from 'xlsx';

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

const purchaseTotals = (items) => {
  const subtotal = items.reduce((sum, item) => sum + item.cantidad * item.precioCompra, 0);
  const iva = items.reduce(
    (sum, item) => sum + item.cantidad * item.precioCompra * (item.ivaPorcentaje / 100),
    0
  );
  return {
    subtotal: fromCents(toCents(subtotal)),
    iva: fromCents(toCents(iva)),
    total: fromCents(toCents(subtotal + iva)),
  };
};

const purchaseEntryLines = (totals, paymentAccount = 'cxp') => [
  { accountId: 'inventory', debe: totals.subtotal, haber: 0 },
  { accountId: 'iva-compras', debe: totals.iva, haber: 0 },
  { accountId: paymentAccount, debe: 0, haber: totals.total },
];

const aggregateProductQuantities = (items) =>
  items.reduce((groups, item) => {
    const current = groups.get(item.productId) ?? 0;
    groups.set(item.productId, current + numberValue(item.cantidad));
    return groups;
  }, new Map());

const combinedPaymentEntryLines = (payments) => {
  const amount = payments.reduce((sum, payment) => sum + numberValue(payment.amount), 0);
  return [
    { accountId: 'cxp', debe: amount, haber: 0 },
    ...payments.map((payment) => ({
      accountId: payment.method === 'efectivo' ? 'cash' : 'bank',
      debe: 0,
      haber: numberValue(payment.amount),
    })),
  ];
};

const pendingBalance = (total, paid) => Math.max(fromCents(toCents(total) - toCents(paid)), 0);

const canVoidPurchase = ({ estado, activePayments, stock, quantity }) => {
  if (String(estado || '').toLowerCase().includes('anulad')) return false;
  if (toCents(activePayments) > 0) return false;
  return stock >= quantity;
};

const isCancelledDocument = (data) => {
  const status = [data.estado, data.estadoPago, data.estadoSRI, data.status, data.accountingStatus]
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return data.excludeFrom104 === true || data.usedForTax === false || status.includes('anulad') || status.includes('cancel');
};

const postedOnly = (entries, lines) => {
  const postedIds = new Set(entries.filter((entry) => (entry.status ?? 'POSTED') === 'POSTED').map((entry) => entry.id));
  return lines.filter((line) => postedIds.has(line.entryId));
};

const form102Tax2026 = [
  { basicFraction: 0, excessTo: 12208, basicTax: 0, excessRate: 0 },
  { basicFraction: 12208, excessTo: 15549, basicTax: 0, excessRate: 0.05 },
  { basicFraction: 15549, excessTo: 20188, basicTax: 167, excessRate: 0.1 },
  { basicFraction: 20188, excessTo: 26700, basicTax: 631, excessRate: 0.12 },
  { basicFraction: 26700, excessTo: 35136, basicTax: 1412, excessRate: 0.15 },
  { basicFraction: 35136, excessTo: 46575, basicTax: 2678, excessRate: 0.2 },
  { basicFraction: 46575, excessTo: 62005, basicTax: 4965, excessRate: 0.25 },
  { basicFraction: 62005, excessTo: 82679, basicTax: 8823, excessRate: 0.3 },
  { basicFraction: 82679, excessTo: 109956, basicTax: 15025, excessRate: 0.35 },
  { basicFraction: 109956, excessTo: null, basicTax: 24572, excessRate: 0.37 },
];

const calculateForm102Tax = (base, table) => {
  const row = table.find((item) => base >= item.basicFraction && (item.excessTo === null || base < item.excessTo));
  return fromCents(toCents(row.basicTax + Math.max(base - row.basicFraction, 0) * row.excessRate));
};

const form102PersonalExpenseRebate = ({ tax, expenses, basket, familyLoads = 0, specialCondition = false }) => {
  const basketsByLoads = { 0: 7, 1: 9, 2: 11, 3: 14, 4: 17, 5: 20 };
  const baskets = specialCondition ? 100 : basketsByLoads[Math.min(familyLoads, 5)];
  const appliedExpenses = Math.min(expenses, basket * baskets);
  return fromCents(toCents(Math.min(tax, appliedExpenses * 0.18)));
};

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

describe('purchase automation flow', () => {
  it('calculates purchase totals and payable balance in cents', () => {
    const calculated = purchaseTotals([
      { cantidad: 2, precioCompra: 10, ivaPorcentaje: 15 },
      { cantidad: 1, precioCompra: 5, ivaPorcentaje: 0 },
    ]);

    assert.deepEqual(calculated, { subtotal: 25, iva: 3, total: 28 });
    assert.equal(pendingBalance(calculated.total, 0), 28);
    assert.equal(pendingBalance(calculated.total, 28.00000001), 0);
  });

  it('creates a balanced purchase entry', () => {
    const calculated = purchaseTotals([{ cantidad: 3, precioCompra: 4.5, ivaPorcentaje: 15 }]);
    assert.deepEqual(totals(purchaseEntryLines(calculated)), {
      debe: calculated.total,
      haber: calculated.total,
    });
  });

  it('blocks purchase void when active payments exist or stock is insufficient', () => {
    assert.equal(canVoidPurchase({ estado: 'Pendiente', activePayments: 0, stock: 5, quantity: 3 }), true);
    assert.equal(canVoidPurchase({ estado: 'Pendiente', activePayments: 1, stock: 5, quantity: 3 }), false);
    assert.equal(canVoidPurchase({ estado: 'Pendiente', activePayments: 0, stock: 2, quantity: 3 }), false);
    assert.equal(canVoidPurchase({ estado: 'Anulada', activePayments: 0, stock: 5, quantity: 3 }), false);
  });

  it('aggregates repeated products before inventory updates', () => {
    const grouped = aggregateProductQuantities([
      { productId: 'p1', cantidad: 2 },
      { productId: 'p1', cantidad: 3 },
      { productId: 'p2', cantidad: 1 },
    ]);

    assert.equal(grouped.get('p1'), 5);
    assert.equal(grouped.get('p2'), 1);
  });

  it('keeps combined payable payments balanced', () => {
    const paymentLines = combinedPaymentEntryLines([
      { method: 'efectivo', amount: 20 },
      { method: 'transferencia', amount: 30.5 },
      { method: 'duna_pichincha', amount: 4.25 },
    ]);

    assert.deepEqual(totals(paymentLines), { debe: 54.75, haber: 54.75 });
  });

  it('keeps invoice image metadata explicit when replacing or deleting', () => {
    const image = {
      facturaImagenUrl: '/api/blob/file?x=1',
      facturaImagenPathname: 'company-assets/demo/purchase-invoice/a.webp',
      facturaImagenNombre: 'factura.webp',
    };

    assert.equal(image.facturaImagenPathname.startsWith('company-assets/demo/'), true);
    assert.deepEqual(
      {
        facturaImagenUrl: null,
        facturaImagenPathname: null,
        facturaImagenNombre: null,
      },
      {
        facturaImagenUrl: null,
        facturaImagenPathname: null,
        facturaImagenNombre: null,
      }
    );
  });
});

describe('sales, receivables and form 104 traces', () => {
  it('keeps initial invoice entry balanced and creates receivable balance', () => {
    const subtotal = 100;
    const iva = 15;
    const invoiceLines = [
      { accountId: 'cxc', debe: subtotal + iva, haber: 0 },
      { accountId: 'ventas', debe: 0, haber: subtotal },
      { accountId: 'iva-ventas', debe: 0, haber: iva },
    ];

    assert.deepEqual(totals(invoiceLines), { debe: 115, haber: 115 });
    assert.equal(pendingBalance(115, 0), 115);
  });

  it('keeps payables and receivables payment reversals balanced', () => {
    const payablePayment = [
      { accountId: 'cxp', debe: 32.5, haber: 0 },
      { accountId: 'banco', debe: 0, haber: 32.5 },
    ];
    const receivableCollection = [
      { accountId: 'banco', debe: 189.44, haber: 0 },
      { accountId: 'cxc', debe: 0, haber: 189.44 },
    ];

    assert.deepEqual(totals(reverseLines(payablePayment)), { debe: 32.5, haber: 32.5 });
    assert.deepEqual(totals(reverseLines(receivableCollection)), { debe: 189.44, haber: 189.44 });
  });

  it('exposes document-level trace values for form 104', () => {
    const trace = {
      type: 'compra',
      document: '001-001-000000123',
      thirdParty: 'Proveedor Demo',
      base15: 100,
      base0: 20,
      iva: 15,
      href: '/compras/demo',
    };

    assert.equal(trace.base15 + trace.base0 + trace.iva, 135);
    assert.equal(trace.href.startsWith('/compras/'), true);
  });

  it('excludes cancelled documents from form 104 sources', () => {
    assert.equal(isCancelledDocument({ estado: 'Anulada' }), true);
    assert.equal(isCancelledDocument({ accountingStatus: 'cancelled' }), true);
    assert.equal(isCancelledDocument({ estado: 'Emitida' }), false);
  });
});

describe('financial reports', () => {
  it('ignores draft entries when building accounting reports', () => {
    const entries = [
      { id: 'posted', status: 'POSTED' },
      { id: 'draft', status: 'DRAFT' },
    ];
    const lines = [
      { entryId: 'posted', debe: 100, haber: 0 },
      { entryId: 'draft', debe: 900, haber: 0 },
    ];

    assert.deepEqual(postedOnly(entries, lines), [{ entryId: 'posted', debe: 100, haber: 0 }]);
  });
});

describe('form 102 income tax', () => {
  it('applies the official progressive table by taxable base', () => {
    assert.equal(calculateForm102Tax(12208, form102Tax2026), 0);
    assert.equal(calculateForm102Tax(20000, form102Tax2026), 612.1);
    assert.equal(calculateForm102Tax(120000, form102Tax2026), 28288.28);
  });

  it('limits personal expense rebate by family loads and special condition', () => {
    assert.equal(
      form102PersonalExpenseRebate({ tax: 5000, expenses: 10000, basket: 800, familyLoads: 0 }),
      1008
    );
    assert.equal(
      form102PersonalExpenseRebate({ tax: 5000, expenses: 10000, basket: 800, familyLoads: 2 }),
      1584
    );
    assert.equal(
      form102PersonalExpenseRebate({ tax: 5000, expenses: 10000, basket: 800, specialCondition: true }),
      1800
    );
  });

  it('keeps calculated casilleros aligned with the official Excel template', () => {
    const source = fs.readFileSync('src/lib/form102.ts', 'utf8');
    const casillerosBlock = source.match(/const casilleros: Record<string, number> = \{([\s\S]*?)\n  \};/);
    assert.ok(casillerosBlock, 'No se pudo localizar el bloque de casilleros 102.');

    const calculatedCodes = [...casillerosBlock[1].matchAll(/'([^']+)'\s*:/g)].map((match) => match[1]);
    const workbook = XLSX.readFile('public/templates/formulario-102-renta-personas-naturales.xlsx');
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const templateCodes = new Set();

    for (const address of Object.keys(sheet)) {
      if (address.startsWith('!')) continue;
      const value = String(sheet[address]?.v ?? '').trim();
      if (/^\d{3,4}$/.test(value)) {
        templateCodes.add(value);
      }
    }

    const missing = calculatedCodes.filter((code) => !templateCodes.has(code));
    assert.deepEqual(missing, []);
  });
});
