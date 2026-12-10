/** Saldos iniciales: lectura del Excel, revisión por fila y líneas del asiento de apertura. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOpeningLines, openingTotals, parseAmount, parseOpeningSheet, reviewOpeningRows, type OpeningAccount } from '../src/lib/opening-balances';

const cuentas: OpeningAccount[] = [
  { id: 'caja', code: '1.1.1.01', name: 'Caja general', type: 'ASSET', acceptsEntries: true },
  { id: 'banco', code: '1.1.1.02', name: 'Banco', type: 'ASSET', acceptsEntries: true },
  { id: 'inv', code: '1.1.3', name: 'Inventarios', type: 'ASSET', acceptsEntries: false },
  { id: 'merc', code: '1.1.3.01', name: 'Mercadería', type: 'ASSET', acceptsEntries: true },
  { id: 'prov', code: '2.1.1.01', name: 'Proveedores', type: 'LIABILITY', acceptsEntries: true },
  { id: 'cap', code: '3.1.01', name: 'Capital social', type: 'EQUITY', acceptsEntries: true },
  { id: 'acum', code: '3.06.01', name: 'Resultados acumulados', type: 'EQUITY', acceptsEntries: true },
  { id: 'ventas', code: '4.1.01', name: 'Ventas', type: 'INCOME', acceptsEntries: true },
  { id: 'vieja', code: '1.1.9.01', name: 'Cuenta vieja', type: 'ASSET', acceptsEntries: true, isActive: false },
];

test('montos en formatos de Excel y de Ecuador', () => {
  assert.equal(parseAmount(1234.567), 1234.57);
  assert.equal(parseAmount('1.234,56'), 1234.56);
  assert.equal(parseAmount('1,234.56'), 1234.56);
  assert.equal(parseAmount('$ 850'), 850);
  assert.equal(parseAmount('(120,00)'), -120);
  assert.equal(parseAmount(''), 0);
  assert.equal(parseAmount('abc'), null);
});

test('lee debe/haber o una sola columna saldo, con encabezados flexibles', () => {
  const { rows, errors } = parseOpeningSheet([
    { Código: '1.1.1.01', Cuenta: 'Caja', Debe: 850, Haber: '' },
    { codigo: '2.1.1.01', debe: '', haber: '7.905,40' },
    { codigo: '3.1.01', saldo: -20000 },
    { codigo: '', debe: 5 },
    { codigo: '', cuenta: '' },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.row, r.code, r.debe, r.haber]),
    [
      [2, '1.1.1.01', 850, 0],
      [3, '2.1.1.01', 0, 7905.4],
      [4, '3.1.01', 0, 20000],
    ]
  );
  assert.deepEqual(errors, ['Fila 5: falta el código de cuenta.']);
});

test('revisa cada fila: inexistente, de grupo, de resultados, inactiva y montos dobles', () => {
  const r = reviewOpeningRows(
    [
      { row: 2, code: '1.1.1.01', debe: 100, haber: 0 },
      { row: 3, code: '1.1.3', debe: 50, haber: 0 },
      { row: 4, code: '9.9.9', debe: 0, haber: 10 },
      { row: 5, code: '4.1.01', debe: 0, haber: 30 },
      { row: 6, code: '1.1.9.01', debe: 5, haber: 0 },
      { row: 7, code: '1.1.1.02', debe: 5, haber: 5 },
    ],
    cuentas
  );
  assert.deepEqual(r.map((x) => x.issue), [null, 'grupo', 'no-existe', 'resultado', 'inactiva', 'monto']);
  const corregida = reviewOpeningRows([{ row: 3, code: '1.1.3', debe: 50, haber: 0, accountId: 'merc' }], cuentas);
  assert.equal(corregida[0].issue, null);
  assert.equal(corregida[0].account?.code, '1.1.3.01');
});

test('arma el asiento solo si cuadra; centavos de diferencia van a la cuenta de redondeo', () => {
  const base = [
    { row: 2, code: '1.1.1.01', debe: 850, haber: 0 },
    { row: 3, code: '1.1.1.02', debe: 14230.55, haber: 0 },
    { row: 4, code: '2.1.1.01', debe: 0, haber: 5080.55 },
    { row: 5, code: '3.1.01', debe: 0, haber: 10000 },
  ];
  const ok = buildOpeningLines(reviewOpeningRows(base, cuentas), null);
  assert.ok('lines' in ok && ok.lines.length === 4);

  const centavos = reviewOpeningRows([...base.slice(0, 3), { row: 5, code: '3.1.01', debe: 0, haber: 9999.97 }], cuentas);
  assert.equal(openingTotals(centavos).difference, 0.03);
  const sinCuenta = buildOpeningLines(centavos, null);
  assert.ok('error' in sinCuenta && /redondeo/.test(sinCuenta.error));
  const conCuenta = buildOpeningLines(centavos, cuentas.find((c) => c.id === 'acum')!);
  assert.ok('lines' in conCuenta);
  const ajuste = conCuenta.lines.at(-1)!;
  assert.deepEqual([ajuste.accountCode, ajuste.debe, ajuste.haber], ['3.06.01', 0, 0.03]);

  const descuadre = buildOpeningLines(reviewOpeningRows(base.slice(0, 3), cuentas), cuentas[6]);
  assert.ok('error' in descuadre && /No cuadra/.test(descuadre.error));

  const conProblema = buildOpeningLines(reviewOpeningRows([...base, { row: 6, code: '9.9', debe: 1, haber: 0 }], cuentas), null);
  assert.ok('error' in conProblema && /1 fila/.test(conProblema.error));
});
