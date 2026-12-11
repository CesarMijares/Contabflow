/**
 * Conciliación tributaria (ítem 64): de la utilidad contable al impuesto a la renta a pagar,
 * con el 15% de participación de trabajadores y el asiento de provisión al 31 de diciembre.
 * Cálculo puro (sin Firestore) para la vista previa, la API y las pruebas.
 *
 * ContabFlow suma los ajustes que el usuario indica; no decide qué gasto es no deducible ni
 * qué ingreso es exento. RIMPE no usa esta conciliación: su impuesto se calcula sobre ingresos.
 */
import { closingEntryIds, countsInBooks, type CloseAccount, type CloseEntry, type CloseLine } from './fiscal-year-close';

export const PROVISION_MODULE = 'conciliacion-tributaria';
export const LABOR_SHARE_RATE = 0.15; // Código del Trabajo, art. 97
export const LOSS_CARRYFORWARD_CAP = 0.25; // LRTI art. 11: hasta 25% de la utilidad gravable del año
export const DEFAULT_COMPANY_RATE = 25;

/** Fila de la tabla progresiva: desde `from`, impuesto fijo `base` más `rate` % del excedente. */
export type TaxBracket = { from: number; base: number; rate: number };

/**
 * Tablas de personas naturales y sucesiones indivisas publicadas por el SRI.
 * 2025: Resolución NAC-DGERCGC24-00000041. 2026: Resolución NAC-DGERCGC25-00000043.
 * Cada año nuevo se agrega aquí cuando el SRI publica la tabla (fines de diciembre).
 */
export const NATURAL_PERSON_TABLES: Record<number, TaxBracket[]> = {
  2025: [
    { from: 0, base: 0, rate: 0 },
    { from: 12081, base: 0, rate: 5 },
    { from: 15387, base: 165, rate: 10 },
    { from: 19978, base: 624, rate: 12 },
    { from: 26422, base: 1398, rate: 15 },
    { from: 34770, base: 2650, rate: 20 },
    { from: 46089, base: 4914, rate: 25 },
    { from: 61359, base: 8731, rate: 30 },
    { from: 81817, base: 14869, rate: 35 },
    { from: 108810, base: 24316, rate: 37 },
  ],
  2026: [
    { from: 0, base: 0, rate: 0 },
    { from: 12208, base: 0, rate: 5 },
    { from: 15549, base: 167, rate: 10 },
    { from: 20188, base: 631, rate: 12 },
    { from: 26700, base: 1412, rate: 15 },
    { from: 35136, base: 2678, rate: 20 },
    { from: 46575, base: 4965, rate: 25 },
    { from: 62005, base: 8823, rate: 30 },
    { from: 82679, base: 15025, rate: 35 },
    { from: 109956, base: 24572, rate: 37 },
  ],
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const pos = (v: unknown) => Math.max(0, round2(num(v)));
const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const has = (name: string, ...words: RegExp[]) => words.every((w) => w.test(normal(name)));

/** Tabla del año, o la más reciente anterior (avisando que no es la del año). */
export function naturalTableFor(year: number): { table: TaxBracket[]; tableYear: number; exact: boolean } {
  const years = Object.keys(NATURAL_PERSON_TABLES).map(Number).sort((a, b) => a - b);
  const tableYear = years.includes(year) ? year : [...years].reverse().find((y) => y <= year) ?? years[0];
  return { table: NATURAL_PERSON_TABLES[tableYear], tableYear, exact: tableYear === year };
}

/** Impuesto causado de una persona natural por la tabla progresiva. */
export function naturalPersonTax(taxBase: number, table: TaxBracket[]) {
  if (taxBase <= 0) return { tax: 0, bracket: table[0] };
  const bracket = [...table].reverse().find((b) => taxBase > b.from) ?? table[0];
  return { tax: round2(bracket.base + ((taxBase - bracket.from) * bracket.rate) / 100), bracket };
}

/* ---------- Clasificación de cuentas ---------- */

export const isLaborShareExpense = (a: CloseAccount) => a.type === 'EXPENSE' && has(a.name, /participacion/, /trabajador/);
export const isIncomeTaxExpense = (a: CloseAccount) =>
  a.type === 'EXPENSE' && has(a.name, /impuesto/, /renta/) && !/diferido/.test(normal(a.name));
const usable = (a: CloseAccount) => a.acceptsEntries !== false && a.isActive !== false;

export type ProvisionAccounts = {
  laborExpense: string;
  laborPayable: string;
  taxExpense: string;
  taxPayable: string;
  withholdings: string;
  advances: string;
};

/** Cuentas sugeridas por nombre; el usuario puede cambiarlas. */
export function suggestProvisionAccounts(accounts: CloseAccount[]): ProvisionAccounts {
  const find = (type: string, ...words: RegExp[]) =>
    accounts.find((a) => a.type === type && usable(a) && has(a.name, ...words))?.id ?? '';
  return {
    laborExpense: accounts.find((a) => usable(a) && isLaborShareExpense(a))?.id ?? '',
    laborPayable: find('LIABILITY', /participacion/, /trabajador/),
    taxExpense: accounts.find((a) => usable(a) && isIncomeTaxExpense(a))?.id ?? '',
    taxPayable: find('LIABILITY', /renta/, /pagar/) || find('LIABILITY', /impuesto/, /renta/),
    withholdings:
      find('ASSET', /retencion/, /renta/) || find('ASSET', /retencion/, /\bir\b/) || find('ASSET', /credito/, /tributario/, /renta/),
    advances: find('ASSET', /anticipo/, /renta/) || find('ASSET', /anticipo/, /\bir\b/),
  };
}

/** Asientos de provisión y sus reversos (no cuentan para el saldo de retenciones previo). */
export function provisionEntryIds(entries: CloseEntry[]): Set<string> {
  const ids = new Set(entries.filter((e) => e.reference?.module === PROVISION_MODULE).map((e) => e.id));
  for (const e of entries) {
    if (e.reference?.module === 'reversal' && e.reference.operationId && ids.has(e.reference.operationId)) ids.add(e.id);
  }
  return ids;
}

/* ---------- Lo que sale de los libros ---------- */

export type BookFigures = {
  incomes: number;
  /** Costos y gastos sin participación de trabajadores ni impuesto a la renta. */
  expenses: number;
  accountingProfit: number;
  /** Participación e impuesto ya registrados en el año (por ejemplo, la provisión). */
  recordedLaborShare: number;
  recordedIncomeTax: number;
  withholdingsBalance: number;
  advancesBalance: number;
};

export function bookFigures({
  accounts,
  entries,
  lines,
  year,
  withholdingsAccountId,
  advancesAccountId,
}: {
  accounts: CloseAccount[];
  entries: CloseEntry[];
  lines: CloseLine[];
  year: number;
  withholdingsAccountId?: string;
  advancesAccountId?: string;
}): BookFigures {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const closing = closingEntryIds(entries);
  const provision = provisionEntryIds(entries);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  let incomes = 0;
  let expenses = 0;
  let laborShare = 0;
  let incomeTax = 0;
  let withholdings = 0;
  let advances = 0;

  for (const line of lines) {
    const entry = entryById.get(line.entryId);
    if (!entry?.date || !countsInBooks(entry.status) || entry.date > to) continue;
    const account = (line.accountId && byId.get(line.accountId)) || (line.accountCode && byCode.get(line.accountCode));
    if (!account) continue;
    const net = num(line.debe) - num(line.haber);
    // Saldos de activo acumulados al 31/12, sin la propia provisión (que los compensa).
    if (!provision.has(entry.id)) {
      if (account.id === withholdingsAccountId) withholdings += net;
      if (account.id === advancesAccountId) advances += net;
    }
    if (entry.date < from || closing.has(entry.id)) continue;
    if (account.type === 'INCOME') incomes -= net;
    else if (account.type === 'EXPENSE') {
      if (isLaborShareExpense(account)) laborShare += net;
      else if (isIncomeTaxExpense(account)) incomeTax += net;
      else expenses += net;
    }
  }

  return {
    incomes: round2(incomes),
    expenses: round2(expenses),
    accountingProfit: round2(incomes - expenses),
    recordedLaborShare: round2(laborShare),
    recordedIncomeTax: round2(incomeTax),
    withholdingsBalance: round2(Math.max(0, withholdings)),
    advancesBalance: round2(Math.max(0, advances)),
  };
}

/** Saldo deudor al 31/12 de cada cuenta de activo, sin la provisión, en una sola pasada. */
export function assetBalancesAt(accounts: CloseAccount[], entries: CloseEntry[], lines: CloseLine[], year: number) {
  const to = `${year}-12-31`;
  const provision = provisionEntryIds(entries);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const out: Record<string, number> = {};
  for (const line of lines) {
    const entry = entryById.get(line.entryId);
    if (!entry?.date || !countsInBooks(entry.status) || entry.date > to || provision.has(entry.id)) continue;
    const account = (line.accountId && byId.get(line.accountId)) || (line.accountCode && byCode.get(line.accountCode));
    if (!account || account.type !== 'ASSET') continue;
    out[account.id] = (out[account.id] ?? 0) + num(line.debe) - num(line.haber);
  }
  for (const key of Object.keys(out)) out[key] = round2(Math.max(0, out[key]));
  return out;
}

/* ---------- La conciliación ---------- */

export type TaxpayerType = 'sociedad' | 'natural';
export type NonDeductible = { concept: string; amount: number };

export type ReconciliationInputs = {
  taxpayer: TaxpayerType;
  hasWorkers: boolean;
  nonDeductibles: NonDeductible[];
  exemptIncome: number;
  exemptExpenses: number;
  lossCarryforward: number;
  additionalDeductions: number;
  /** Tarifa de sociedades en %; se ignora para personas naturales. */
  companyRate: number;
  /** Rebaja por gastos personales y otras; solo personas naturales. */
  personalRebate: number;
  /** null = usar el saldo de los libros. */
  withholdings: number | null;
  advances: number | null;
};

export const defaultInputs = (taxpayer: TaxpayerType): ReconciliationInputs => ({
  taxpayer,
  hasWorkers: true,
  nonDeductibles: [],
  exemptIncome: 0,
  exemptExpenses: 0,
  lossCarryforward: 0,
  additionalDeductions: 0,
  companyRate: DEFAULT_COMPANY_RATE,
  personalRebate: 0,
  withholdings: null,
  advances: null,
});

/** Limpia lo que llega del navegador: números positivos, conceptos con texto, tarifa 0–50. */
export function sanitizeInputs(raw: any, fallbackTaxpayer: TaxpayerType): ReconciliationInputs {
  const base = defaultInputs(raw?.taxpayer === 'natural' || raw?.taxpayer === 'sociedad' ? raw.taxpayer : fallbackTaxpayer);
  const rate = num(raw?.companyRate ?? DEFAULT_COMPANY_RATE);
  const optional = (v: unknown) => (v === null || v === undefined || v === '' ? null : pos(v));
  return {
    ...base,
    hasWorkers: raw?.hasWorkers !== false,
    nonDeductibles: (Array.isArray(raw?.nonDeductibles) ? raw.nonDeductibles : [])
      .slice(0, 50)
      .map((n: any) => ({ concept: String(n?.concept ?? '').trim().slice(0, 120), amount: pos(n?.amount) }))
      .filter((n: NonDeductible) => n.concept && n.amount > 0),
    exemptIncome: pos(raw?.exemptIncome),
    exemptExpenses: pos(raw?.exemptExpenses),
    lossCarryforward: pos(raw?.lossCarryforward),
    additionalDeductions: pos(raw?.additionalDeductions),
    companyRate: Math.min(50, Math.max(0, round2(rate))),
    personalRebate: pos(raw?.personalRebate),
    withholdings: optional(raw?.withholdings),
    advances: optional(raw?.advances),
  };
}

export type Reconciliation = {
  year: number;
  taxpayer: TaxpayerType;
  incomes: number;
  expenses: number;
  accountingProfit: number;
  laborShare: number;
  nonDeductibles: number;
  exemptIncome: number;
  exemptExpenses: number;
  laborShareOnExempt: number;
  lossCarryforwardRequested: number;
  lossCarryforwardCap: number;
  lossCarryforward: number;
  additionalDeductions: number;
  /** Negativa = pérdida tributaria. */
  taxableIncome: number;
  taxBase: number;
  rate: number | null;
  bracket: TaxBracket | null;
  tableYear: number | null;
  tableIsExact: boolean;
  taxBeforeRebate: number;
  personalRebate: number;
  incomeTax: number;
  withholdings: number;
  advances: number;
  /** Positivo = a pagar; negativo = saldo a favor. */
  payable: number;
  effectiveRate: number;
  warnings: string[];
};

export function computeReconciliation(year: number, books: BookFigures, inputs: ReconciliationInputs): Reconciliation {
  const warnings: string[] = [];
  const profit = books.accountingProfit;
  const laborShare = inputs.hasWorkers && profit > 0 ? round2(profit * LABOR_SHARE_RATE) : 0;
  const nonDeductibles = round2(inputs.nonDeductibles.reduce((s, n) => s + n.amount, 0));
  const exemptNet = inputs.exemptIncome - inputs.exemptExpenses;
  const laborShareOnExempt = inputs.hasWorkers && exemptNet > 0 ? round2(exemptNet * LABOR_SHARE_RATE) : 0;

  const beforeLosses = round2(
    profit -
      laborShare -
      inputs.exemptIncome +
      nonDeductibles +
      inputs.exemptExpenses +
      laborShareOnExempt -
      inputs.additionalDeductions
  );
  const lossCap = round2(Math.max(0, beforeLosses) * LOSS_CARRYFORWARD_CAP);
  const loss = Math.min(inputs.lossCarryforward, lossCap);
  if (inputs.lossCarryforward > lossCap) {
    warnings.push(`La amortización de pérdidas se limitó a $ ${lossCap.toFixed(2)} (25% de la utilidad gravable).`);
  }
  const taxableIncome = round2(beforeLosses - loss);
  const taxBase = Math.max(0, taxableIncome);

  let rate: number | null = null;
  let bracket: TaxBracket | null = null;
  let tableYear: number | null = null;
  let tableIsExact = true;
  let taxBeforeRebate = 0;
  if (inputs.taxpayer === 'sociedad') {
    rate = inputs.companyRate;
    taxBeforeRebate = round2((taxBase * rate) / 100);
  } else {
    const t = naturalTableFor(year);
    tableYear = t.tableYear;
    tableIsExact = t.exact;
    const r = naturalPersonTax(taxBase, t.table);
    bracket = r.bracket;
    taxBeforeRebate = r.tax;
    if (!t.exact) warnings.push(`No tenemos la tabla de ${year}; se usó la de ${t.tableYear}. Confírmala con el SRI.`);
  }
  const personalRebate = inputs.taxpayer === 'natural' ? Math.min(inputs.personalRebate, taxBeforeRebate) : 0;
  const incomeTax = round2(taxBeforeRebate - personalRebate);
  const withholdings = inputs.withholdings ?? books.withholdingsBalance;
  const advances = inputs.advances ?? books.advancesBalance;
  const payable = round2(incomeTax - withholdings - advances);

  if (profit <= 0) warnings.push('El año no tiene utilidad contable: no hay participación de trabajadores.');
  if (taxableIncome < 0) warnings.push(`Pérdida tributaria de $ ${Math.abs(taxableIncome).toFixed(2)}: podrás amortizarla en los próximos 5 años.`);
  if (inputs.exemptExpenses > 0 && inputs.exemptIncome === 0) warnings.push('Hay gastos para generar ingresos exentos, pero ningún ingreso exento.');

  return {
    year,
    taxpayer: inputs.taxpayer,
    incomes: books.incomes,
    expenses: books.expenses,
    accountingProfit: profit,
    laborShare,
    nonDeductibles,
    exemptIncome: inputs.exemptIncome,
    exemptExpenses: inputs.exemptExpenses,
    laborShareOnExempt,
    lossCarryforwardRequested: inputs.lossCarryforward,
    lossCarryforwardCap: lossCap,
    lossCarryforward: round2(loss),
    additionalDeductions: inputs.additionalDeductions,
    taxableIncome,
    taxBase: round2(taxBase),
    rate,
    bracket,
    tableYear,
    tableIsExact,
    taxBeforeRebate,
    personalRebate: round2(personalRebate),
    incomeTax,
    withholdings: round2(withholdings),
    advances: round2(advances),
    payable,
    effectiveRate: profit > 0 ? round2((incomeTax / profit) * 100) : 0, // impuesto / utilidad contable
    warnings,
  };
}

/* ---------- Asiento de provisión al 31/12 ---------- */

export type ProvisionLine = { accountId: string; accountCode: string; accountName: string; debe: number; haber: number; detalle: string };

/**
 * Participación (gasto contra pasivo) e impuesto causado (gasto) compensado con retenciones y
 * anticipo hasta el monto del impuesto; el resto va al pasivo. Lo que sobra de retenciones
 * queda en su cuenta como crédito tributario (saldo a favor).
 */
export function buildProvisionLines(
  rec: Reconciliation,
  accounts: CloseAccount[],
  chosen: ProvisionAccounts
): { lines: ProvisionLine[] } | { error: string } {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const pick = (id: string, type: string, label: string): { account: CloseAccount } | { error: string } => {
    const a = byId.get(id);
    if (!a) return { error: `Elige la cuenta de ${label}.` };
    if (a.type !== type || !usable(a)) return { error: `La cuenta de ${label} (${a.code}) no sirve: debe ser ${type === 'EXPENSE' ? 'de gasto' : type === 'LIABILITY' ? 'de pasivo' : 'de activo'} y aceptar movimientos.` };
    return { account: a };
  };
  if (rec.laborShare <= 0 && rec.incomeTax <= 0) return { error: 'No hay participación ni impuesto que provisionar.' };

  const lines: ProvisionLine[] = [];
  const push = (a: CloseAccount, debe: number, haber: number, detalle: string) =>
    lines.push({ accountId: a.id, accountCode: a.code, accountName: a.name, debe: round2(debe), haber: round2(haber), detalle });
  const y = rec.year;

  if (rec.laborShare > 0) {
    const exp = pick(chosen.laborExpense, 'EXPENSE', 'gasto de participación de trabajadores');
    const pay = pick(chosen.laborPayable, 'LIABILITY', 'participación de trabajadores por pagar');
    if ('error' in exp) return exp;
    if ('error' in pay) return pay;
    push(exp.account, rec.laborShare, 0, `15% participación trabajadores ${y}`);
    push(pay.account, 0, rec.laborShare, `15% participación trabajadores ${y}`);
  }

  if (rec.incomeTax > 0) {
    const exp = pick(chosen.taxExpense, 'EXPENSE', 'gasto de impuesto a la renta');
    if ('error' in exp) return exp;
    push(exp.account, rec.incomeTax, 0, `Impuesto a la renta causado ${y}`);
    let left = rec.incomeTax;
    const apply = (amount: number, id: string, label: string, detalle: string): { error: string } | null => {
      const used = round2(Math.min(amount, left));
      if (used <= 0) return null;
      const acc = pick(id, 'ASSET', label);
      if ('error' in acc) return acc;
      push(acc.account, 0, used, detalle);
      left = round2(left - used);
      return null;
    };
    const w = apply(rec.withholdings, chosen.withholdings, 'retenciones de renta por cobrar', `Retenciones compensadas ${y}`);
    if (w) return w;
    const a = apply(rec.advances, chosen.advances, 'anticipo de impuesto a la renta', `Anticipo compensado ${y}`);
    if (a) return a;
    if (left > 0) {
      const pay = pick(chosen.taxPayable, 'LIABILITY', 'impuesto a la renta por pagar');
      if ('error' in pay) return pay;
      push(pay.account, 0, left, `Impuesto a la renta por pagar ${y}`);
    }
  }

  const debe = round2(lines.reduce((s, l) => s + l.debe, 0));
  const haber = round2(lines.reduce((s, l) => s + l.haber, 0));
  if (debe !== haber) return { error: 'El asiento de provisión no cuadra.' };
  return { lines };
}
