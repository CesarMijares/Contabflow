import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  RESULTADO_EJERCICIO,
  RESULTADOS_ACUMULADOS,
  computeFinancialStatements,
  withChartNames,
  type FirestoreAccount,
  type JournalEntry,
  type JournalLine,
} from '../src/lib/financial-statements';

const cuentas: FirestoreAccount[] = [
  { id: 'a1100', code: '1100', name: 'Bancos', type: 'ASSET' },
  { id: 'a1200', code: '1200', name: 'Cuentas por cobrar', type: 'ASSET' },
  { id: 'a1201', code: '1201', name: 'Caja chica', type: 'ASSET', isActive: false },
  { id: 'a2100', code: '2100', name: 'Cuentas por pagar', type: 'LIABILITY' },
  { id: 'a3000', code: '3000', name: 'Capital', type: 'EQUITY' },
  { id: 'a4000', code: '4000', name: 'Ingresos por ventas', type: 'INCOME' },
  { id: 'a5000', code: '5000', name: 'Gastos operativos', type: 'EXPENSE' },
] as FirestoreAccount[];

let n = 0;
function asiento(date: string, ...movs: [string, number, number][]) {
  const id = `e${++n}`;
  const entry: JournalEntry = { id, date, status: 'POSTED' };
  const lines: JournalLine[] = movs.map(([accountId, debe, haber], i) => ({
    id: `${id}-${i}`,
    entryId: id,
    accountId,
    accountCode: cuentas.find((c) => c.id === accountId)?.code ?? accountId,
    accountName: 'nombre viejo',
    debe,
    haber,
  }));
  return { entry, lines };
}

function calcular(asientos: ReturnType<typeof asiento>[], reportDate = '2026-12-03') {
  return computeFinancialStatements({
    accounts: cuentas,
    journalEntries: asientos.map((a) => a.entry),
    journalLines: asientos.flatMap((a) => a.lines),
    reportDate,
  });
}

describe('Balance General', () => {
  it('cuadra sumando el resultado del ejercicio al patrimonio (caso real: diferencia de $22.975,22)', () => {
    const r = calcular([
      asiento('2026-01-02', ['a1100', 26000, 0], ['a3000', 0, 26000]),
      asiento('2026-03-10', ['a1200', 36000, 0], ['a4000', 0, 36000]),
      asiento('2026-04-15', ['a5000', 13024.78, 0], ['a1100', 0, 13024.78]),
      asiento('2026-05-01', ['a1100', 1000, 0], ['a2100', 0, 1000]),
    ]);
    const resultado = r.sections.equity.find((row) => row.name === RESULTADO_EJERCICIO);
    assert.equal(Number(resultado?.amount.toFixed(2)), 22975.22);
    assert.equal(r.difference, 0);
    assert.equal(Number(r.totalAssets.toFixed(2)), Number(r.totalLiabilitiesAndEquity.toFixed(2)));
  });

  it('separa resultados de años anteriores sin asiento de cierre', () => {
    const r = calcular([
      asiento('2025-06-01', ['a1100', 500, 0], ['a4000', 0, 500]),
      asiento('2026-02-01', ['a1100', 200, 0], ['a4000', 0, 200]),
    ]);
    assert.equal(r.sections.equity.find((row) => row.name === RESULTADOS_ACUMULADOS)?.amount, 500);
    assert.equal(r.sections.equity.find((row) => row.name === RESULTADO_EJERCICIO)?.amount, 200);
    assert.equal(r.netIncome, 200);
    assert.equal(r.difference, 0);
  });

  it('incluye cuentas inactivas con saldo y avisa de activos negativos', () => {
    const r = calcular([
      asiento('2026-01-02', ['a1100', 1000, 0], ['a3000', 0, 1000]),
      asiento('2026-01-03', ['a5000', 218.08, 0], ['a1201', 0, 218.08]),
    ]);
    assert.ok(r.sections.currentAssets.some((row) => row.code === '1201' && row.amount === -218.08));
    assert.deepEqual(r.warnings.negativeAssets.map((row) => row.code), ['1201']);
    assert.equal(r.difference, 0);
  });

  it('avisa de movimientos con cuentas inexistentes', () => {
    const a = asiento('2026-01-02', ['a1100', 100, 0], ['borrada', 0, 100]);
    a.lines[1].accountCode = '9999';
    const r = calcular([a]);
    assert.equal(r.warnings.orphanLines, 1);
    assert.equal(r.warnings.orphanNet, -100);
  });

  it('ignora asientos posteriores a la fecha del reporte y borradores', () => {
    const borrador = asiento('2026-01-05', ['a1100', 999, 0], ['a4000', 0, 999]);
    borrador.entry.status = 'DRAFT';
    const r = calcular([
      asiento('2026-01-02', ['a1100', 100, 0], ['a3000', 0, 100]),
      asiento('2026-12-31', ['a1100', 50, 0], ['a4000', 0, 50]),
      borrador,
    ]);
    assert.equal(r.totalAssets, 100);
    assert.equal(r.netIncome, 0);
  });
});

describe('nombres de cuentas', () => {
  it('usa el nombre actual del plan de cuentas, no el guardado en la línea', () => {
    const lines = withChartNames(
      [
        { accountId: 'a1200', accountCode: '1200', accountName: 'Caja' },
        { accountCode: '1100', accountName: 'Bancos viejo' },
        { accountId: 'x', accountCode: '9999', accountName: 'Sin plan' },
      ],
      cuentas
    );
    assert.deepEqual(lines.map((l) => l.accountName), ['Cuentas por cobrar', 'Bancos', 'Sin plan']);
  });
});
