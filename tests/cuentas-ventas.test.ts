/**
 * Cuentas de ventas automáticas (H-15 del plan de pruebas). La factura 001-001-000000131 de E1 acreditó
 * 4.540 de ventas a «IVA en ventas por pagar». El selector ahora exige el tipo de cuenta y reparte la base
 * por tarifa y por servicio.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountType, chooseSalesAccounts, isServiceProduct, rateOfLine, splitSalesBase, type AccountData } from '@/lib/sales-accounts-core';

// Plan de cuentas de referencia del plan de pruebas (sin campo type, como lo deja la importación de Excel).
const PLAN: AccountData[] = [
  ['1.1.01.01', 'Caja general'],
  ['1.1.02.05', 'Cuentas por cobrar clientes'],
  ['1.1.03.01', 'Inventario de mercaderías'],
  ['2.1.01.01', 'Cuentas por pagar proveedores'],
  ['2.1.02.01', 'IVA en ventas por pagar'],
  ['2.1.02.02', 'Retenciones de IVA por pagar'],
  ['2.1.02.04', 'Impuesto por pagar SRI (liquidación 104)'],
  ['2.1.05.01', 'Anticipos de clientes'],
  ['4.1.01.01', 'Ventas tarifa 15%'],
  ['4.1.01.02', 'Ventas tarifa 0%'],
  ['4.1.01.03', 'Ventas tarifa 5%'],
  ['4.1.02.01', 'Prestación de servicios'],
  ['4.1.03.01', '(-) Devoluciones y descuentos en ventas'],
  ['4.2.01.01', 'Otros ingresos (recargos por mora)'],
  ['5.1.01.01', 'Costo de ventas'],
].map(([code, name]) => ({ id: code.replace(/\./g, ''), code, name }) as AccountData);

const byCode = (accounts: { account: AccountData; cents: number }[]) =>
  Object.fromEntries(accounts.map((g) => [g.account.code, g.cents / 100]));

test('el tipo sale del primer dígito del código cuando la cuenta no lo trae', () => {
  assert.equal(accountType({ id: 'x', code: '2.1.02.01', name: 'IVA en ventas por pagar' } as AccountData), 'LIABILITY');
  assert.equal(accountType({ id: 'y', code: '4.1.01.01', name: 'Ventas tarifa 15%' } as AccountData), 'INCOME');
});

test('H-15: «IVA en ventas por pagar» nunca es la cuenta de ventas', () => {
  const c = chooseSalesAccounts(PLAN);
  assert.equal(c.iva?.code, '2.1.02.01');
  assert.equal(c.receivable?.code, '1.1.02.05');
  for (const a of [c.sales, c.byRate['0'], c.byRate['5'], c.byRate['15'], c.services, c.otherIncome]) {
    assert.ok(a && accountType(a) === 'INCOME', `${a?.code} ${a?.name} debería ser un ingreso`);
  }
  assert.equal(c.byRate['15']?.code, '4.1.01.01');
  assert.equal(c.byRate['0']?.code, '4.1.01.02');
  assert.equal(c.byRate['5']?.code, '4.1.01.03');
  assert.equal(c.services?.code, '4.1.02.01');
  assert.equal(c.returns?.code, '4.1.03.01');
  assert.equal(c.otherIncome?.code, '4.2.01.01');
});

test('E1 factura 131: 2.460 a la tarifa 15 % y 2.080 a la tarifa 0 %', () => {
  const c = chooseSalesAccounts(PLAN);
  const grupos = splitSalesBase(
    c,
    [
      { base: 1460, tarifaIva: 15 },
      { base: 1000, tarifaIva: '15' },
      { base: 2080, tarifaIva: 0 },
    ],
    454000
  );
  assert.deepEqual(byCode(grupos), { '4.1.01.01': 2460, '4.1.01.02': 2080 });
});

test('E2: los servicios van a «Prestación de servicios» aunque tengan IVA 15 %', () => {
  const c = chooseSalesAccounts(PLAN);
  const grupos = splitSalesBase(
    c,
    [
      { base: 900, tarifaIva: 15, esServicio: true },
      { base: 300, tarifaIva: 15 },
    ],
    120000
  );
  assert.deepEqual(byCode(grupos), { '4.1.02.01': 900, '4.1.01.01': 300 });
});

test('la suma siempre cuadra con la base del documento (el redondeo va a la cuenta mayor)', () => {
  const c = chooseSalesAccounts(PLAN);
  const grupos = splitSalesBase(c, [{ base: 10.005, tarifaIva: 15 }, { base: 3.333, tarifaIva: 0 }], 1334);
  assert.equal(grupos.reduce((s, g) => s + g.cents, 0), 1334);
});

test('sin cuentas por tarifa, todo va a la cuenta de ventas general', () => {
  const plan = [
    { id: 'a', code: '2.1.02', name: 'IVA cobrado en ventas' },
    { id: 'b', code: '4.1.01', name: 'Ventas' },
  ] as AccountData[];
  const c = chooseSalesAccounts(plan);
  assert.equal(c.iva?.code, '2.1.02');
  assert.deepEqual(byCode(splitSalesBase(c, [{ base: 10, tarifaIva: 15 }, { base: 5, tarifaIva: 0 }], 1500)), { '4.1.01': 15 });
});

test('las tarifas se leen de números, textos y códigos del SRI', () => {
  assert.equal(rateOfLine(15), '15');
  assert.equal(rateOfLine('0'), '0');
  assert.equal(rateOfLine(5), '5');
});

test('H-17: servicio es el tipo o una categoría que empieza por «Servicio»; lo demás controla stock', () => {
  for (const p of [{ categoria_nombre: 'Servicios' }, { categoria_nombre: 'servicio técnico' }, { tipo: 'Servicio' }, { tipo: 'servicio', categoria_nombre: 'Materiales' }]) {
    assert.equal(isServiceProduct(p), true, JSON.stringify(p));
  }
  for (const p of [{ categoria_nombre: 'Repuestos y servicios' }, { categoria_nombre: 'Autoservicio' }, { categoria_nombre: 'Materiales' }, { tipo: 'producto', categoria_nombre: 'Servicios' }, {}, undefined]) {
    assert.equal(isServiceProduct(p), false, JSON.stringify(p));
  }
});
