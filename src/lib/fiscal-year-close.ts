/**
 * Cierre del ejercicio: lleva a cero las cuentas de ingresos y gastos del año y pasa el
 * resultado a una cuenta de patrimonio. Cálculo puro (sin Firestore) para la vista
 * previa, la API y las pruebas.
 */

export type CloseAccount = {
  id: string;
  code: string;
  name: string;
  type?: string;
  acceptsEntries?: boolean;
  isActive?: boolean;
};

export type CloseEntry = {
  id: string;
  date?: string;
  status?: string;
  reference?: { module?: string; operationId?: string } | null;
};

export type CloseLine = {
  entryId: string;
  accountId?: string;
  accountCode?: string;
  debe?: number | string;
  haber?: number | string;
};

export type ClosingLine = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle: string;
};

export const CLOSING_MODULE = 'cierre';
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Un asiento cuenta en los libros si está contabilizado o fue revertido: el reverso
 * es otro asiento que lo anula. Si se ignora el revertido, el reverso lo resta dos veces.
 */
export const countsInBooks = (status?: string) => {
  const s = status ?? 'POSTED';
  return s === 'POSTED' || s === 'REVERSED';
};

/** Asientos de cierre y sus reversos: no forman parte del Estado de Resultados. */
export function closingEntryIds(entries: CloseEntry[]): Set<string> {
  const ids = new Set(entries.filter((e) => e.reference?.module === CLOSING_MODULE).map((e) => e.id));
  for (const e of entries) {
    if (e.reference?.module === 'reversal' && e.reference.operationId && ids.has(e.reference.operationId)) ids.add(e.id);
  }
  return ids;
}

/** Cuánto resultado trasladaron los asientos de cierre (y sus reversos) en un rango de fechas. */
export function closedResult(
  accounts: CloseAccount[],
  entries: CloseEntry[],
  lines: CloseLine[],
  from: string,
  to: string
) {
  const closing = closingEntryIds(entries);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  let total = 0;
  for (const line of lines) {
    if (!closing.has(line.entryId)) continue;
    const entry = entryById.get(line.entryId);
    if (!entry?.date || !countsInBooks(entry.status) || entry.date < from || entry.date > to) continue;
    const account = (line.accountId && byId.get(line.accountId)) || (line.accountCode && byCode.get(line.accountCode));
    if (!account) continue;
    if (account.type === 'INCOME') total += num(line.debe) - num(line.haber);
    if (account.type === 'EXPENSE') total -= num(line.haber) - num(line.debe);
  }
  return round2(total);
}

export type YearCloseResult = {
  year: number;
  date: string;
  rows: Array<{ account: CloseAccount; net: number }>;
  incomes: number;
  expenses: number;
  netIncome: number;
  checks: {
    drafts: number;
    trialDifference: number;
    laborShare: number;
    incomeTax: number;
    decemberDepreciation: number;
    priorYearUnclosed: boolean;
  };
  activeClosing: CloseEntry | null;
  history: CloseEntry[];
};

const matches = (name: string, ...patterns: RegExp[]) => patterns.every((p) => p.test(name));
const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function computeYearClose({
  accounts,
  entries,
  lines,
  year,
}: {
  accounts: CloseAccount[];
  entries: CloseEntry[];
  lines: CloseLine[];
  year: number;
}): YearCloseResult {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const closing = closingEntryIds(entries);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const entryById = new Map(entries.map((e) => [e.id, e]));

  const net = new Map<string, number>(); // debe − haber del año, por cuenta de resultados
  let trialDebe = 0;
  let trialHaber = 0;
  let laborShare = 0;
  let incomeTax = 0;
  let decemberDepreciation = 0;
  let priorYearUnclosed = false;

  for (const line of lines) {
    const entry = entryById.get(line.entryId);
    if (!entry?.date || !countsInBooks(entry.status)) continue;
    const account = (line.accountId && byId.get(line.accountId)) || (line.accountCode && byCode.get(line.accountCode));
    const debe = num(line.debe);
    const haber = num(line.haber);
    if (entry.date <= to) {
      trialDebe += debe;
      trialHaber += haber;
    }
    if (!account || (account.type !== 'INCOME' && account.type !== 'EXPENSE')) continue;
    if (entry.date < from) {
      if (!closing.has(entry.id)) priorYearUnclosed = true;
      continue;
    }
    if (entry.date > to || closing.has(entry.id)) continue;
    net.set(account.id, (net.get(account.id) ?? 0) + debe - haber);
    if (account.type === 'EXPENSE') {
      const name = normal(account.name);
      if (matches(name, /participacion/, /trabajador/)) laborShare += debe - haber;
      if (matches(name, /impuesto/, /renta/)) incomeTax += debe - haber;
      if (/depreciacion/.test(name) && entry.date >= `${year}-12-01`) decemberDepreciation += debe - haber;
    }
  }

  // Los resultados de años anteriores ya cerrados se compensan: solo avisamos si quedan.
  if (priorYearUnclosed) {
    const priorNet = new Map<string, number>();
    for (const line of lines) {
      const entry = entryById.get(line.entryId);
      if (!entry?.date || entry.date >= from || !countsInBooks(entry.status)) continue;
      const account = (line.accountId && byId.get(line.accountId)) || (line.accountCode && byCode.get(line.accountCode));
      if (!account || (account.type !== 'INCOME' && account.type !== 'EXPENSE')) continue;
      priorNet.set(account.id, (priorNet.get(account.id) ?? 0) + num(line.debe) - num(line.haber));
    }
    priorYearUnclosed = [...priorNet.values()].some((v) => Math.abs(v) >= 0.005);
  }

  const rows = [...net.entries()]
    .map(([id, value]) => ({ account: byId.get(id)!, net: round2(value) }))
    .filter((r) => Math.abs(r.net) >= 0.01)
    .sort((a, b) => a.account.code.localeCompare(b.account.code, 'es', { numeric: true }));

  const incomes = round2(rows.filter((r) => r.account.type === 'INCOME').reduce((s, r) => s - r.net, 0));
  const expenses = round2(rows.filter((r) => r.account.type === 'EXPENSE').reduce((s, r) => s + r.net, 0));

  const yearClosings = entries
    .filter((e) => e.reference?.module === CLOSING_MODULE && e.reference.operationId === String(year))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  return {
    year,
    date: to,
    rows,
    incomes,
    expenses,
    netIncome: round2(incomes - expenses),
    checks: {
      drafts: entries.filter((e) => e.status === 'DRAFT' && e.date && e.date >= from && e.date <= to).length,
      trialDifference: round2(trialDebe - trialHaber),
      laborShare: round2(laborShare),
      incomeTax: round2(incomeTax),
      decemberDepreciation: round2(decemberDepreciation),
      priorYearUnclosed,
    },
    activeClosing: yearClosings.find((e) => e.status === 'POSTED') ?? null,
    history: entries.filter((e) => e.reference?.module === CLOSING_MODULE),
  };
}

/** Líneas del asiento de cierre: cada cuenta de resultados a cero y la diferencia al patrimonio. */
export function buildClosingLines(close: YearCloseResult, equity: CloseAccount): { lines: ClosingLine[] } | { error: string } {
  if (!close.rows.length) return { error: `No hay ingresos ni gastos en ${close.year}.` };
  if (equity.type !== 'EQUITY' || equity.acceptsEntries === false || equity.isActive === false) {
    return { error: 'El resultado debe ir a una cuenta de patrimonio que acepte movimientos.' };
  }
  const lines: ClosingLine[] = close.rows.map(({ account, net }) => ({
    accountId: account.id,
    accountCode: account.code,
    accountName: account.name,
    debe: net < 0 ? -net : 0,
    haber: net > 0 ? net : 0,
    detalle: `Cierre del ejercicio ${close.year}`,
  }));
  const debe = round2(lines.reduce((s, l) => s + l.debe, 0));
  const haber = round2(lines.reduce((s, l) => s + l.haber, 0));
  const result = round2(debe - haber); // = utilidad neta
  if (Math.abs(result) >= 0.01) {
    lines.push({
      accountId: equity.id,
      accountCode: equity.code,
      accountName: equity.name,
      debe: result < 0 ? -result : 0,
      haber: result > 0 ? result : 0,
      detalle: result > 0 ? `Utilidad del ejercicio ${close.year}` : `Pérdida del ejercicio ${close.year}`,
    });
  }
  return { lines };
}

/** Cuenta de patrimonio sugerida según el resultado. */
export function suggestEquityAccount(accounts: CloseAccount[], netIncome: number) {
  const candidates = accounts.filter((a) => a.type === 'EQUITY' && a.acceptsEntries !== false && a.isActive !== false);
  const byName = (re: RegExp) => candidates.find((a) => re.test(normal(a.name)));
  return (
    (netIncome < 0 ? byName(/perdida.*ejercicio/) : byName(/utilidad.*ejercicio/)) ??
    byName(/resultado.*ejercicio/) ??
    byName(/(utilidad|ganancia).*ejercicio/) ??
    null
  );
}
