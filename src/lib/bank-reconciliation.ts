/**
 * Conciliación bancaria (ítem 39): lectura del estado de cuenta, emparejamiento con los
 * movimientos de la cuenta bancaria en los libros y cálculo de la diferencia.
 * Cálculo puro para la pantalla, la API y las pruebas.
 */

export type ColumnKey = 'fecha' | 'concepto' | 'documento' | 'debito' | 'credito' | 'monto' | 'saldo' | 'tipo';
export type ColumnMapping = Partial<Record<ColumnKey, string>>;

export type BankMovement = {
  /** Fila del archivo (2 = primera fila de datos). */
  row: number;
  date: string; // AAAA-MM-DD
  concept: string;
  document: string;
  /** Positivo = entra dinero (crédito del banco); negativo = sale (débito). */
  amount: number;
  balance: number | null;
};

export type BookMovement = {
  lineId: string;
  entryId: string;
  date: string;
  description: string;
  /** debe − haber de la cuenta bancaria: positivo = entra dinero. */
  amount: number;
};

export type Pair = { bankRow: number; lineIds: string[]; kind: 'auto' | 'manual' };

const round2 = (n: number) => Math.round(n * 100) / 100;
const cents = (n: number) => Math.round(n * 100);
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const KEYWORDS: Record<ColumnKey, string[]> = {
  fecha: ['fecha', 'fechamovimiento', 'fechatransaccion', 'fechacontable', 'date'],
  concepto: ['concepto', 'descripcion', 'detalle', 'transaccion', 'referenciadetalle', 'description', 'glosa', 'movimiento', 'descripcionmovimiento'],
  documento: ['documento', 'numdocumento', 'nrodocumento', 'referencia', 'comprobante', 'cheque', 'nodocumento', 'numerodocumento', 'secuencial', 'numtransaccion'],
  debito: ['debito', 'debitos', 'cargo', 'cargos', 'egreso', 'egresos', 'retiro', 'retiros', 'debe'],
  credito: ['credito', 'creditos', 'abono', 'abonos', 'ingreso', 'ingresos', 'deposito', 'depositos', 'haber'],
  monto: ['monto', 'valor', 'importe', 'amount'],
  saldo: ['saldo', 'saldodisponible', 'saldocontable', 'balance', 'saldofinal'],
  tipo: ['tipo', 'tipomovimiento', 'dc', 'debcred', 'naturaleza'],
};

/** Reconoce las columnas por su encabezado («Débito», «Créditos», «Saldo disponible»…). */
export function detectColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const taken = new Set<string>();
  for (const key of Object.keys(KEYWORDS) as ColumnKey[]) {
    const exact = headers.find((h) => !taken.has(h) && KEYWORDS[key].includes(norm(h)));
    const partial = exact ?? headers.find((h) => !taken.has(h) && KEYWORDS[key].some((k) => norm(h).startsWith(k)));
    if (partial) {
      mapping[key] = partial;
      taken.add(partial);
    }
  }
  return mapping;
}

export function mappingProblem(mapping: ColumnMapping): string | null {
  if (!mapping.fecha) return 'Falta la columna de fecha.';
  if (!mapping.monto && !(mapping.debito || mapping.credito)) return 'Falta el monto: elige «Monto» o las columnas de débito y crédito.';
  return null;
}

/** Número con formato de Excel, «1.234,56», «1,234.56», «(120,00)» o «-120». */
export function parseMoney(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? round2(value) : null;
  let text = String(value).trim().replace(/[$\s]/g, '');
  if (!text) return 0;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  }
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma > lastDot) text = text.replace(/\./g, '').replace(',', '.');
  else text = text.replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = round2(Number(text));
  return negative ? -n : n;
}

/** Fecha de Excel (Date) o texto dd/mm/aaaa, dd-mm-aaaa, aaaa-mm-dd. */
export function parseBankDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const t = String(value ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    const month = Number(m[2]);
    const day = Number(m[1]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return null;
}

export function parseStatement(rows: Record<string, unknown>[], mapping: ColumnMapping) {
  const movements: BankMovement[] = [];
  const errors: string[] = [];
  rows.forEach((raw, index) => {
    const row = index + 2;
    const values = Object.values(raw).map((v) => String(v ?? '').trim());
    if (!values.some(Boolean)) return;
    const date = parseBankDate(mapping.fecha ? raw[mapping.fecha] : '');
    if (!date) {
      // Filas de títulos, totales o pie de página: se ignoran si no traen fecha ni montos.
      const looksLikeData = [mapping.debito, mapping.credito, mapping.monto].some((k) => k && parseMoney(raw[k]));
      if (looksLikeData) errors.push(`Fila ${row}: fecha no reconocida.`);
      return;
    }
    let amount: number | null;
    if (mapping.monto) {
      amount = parseMoney(raw[mapping.monto]);
    } else {
      const debit = parseMoney(mapping.debito ? raw[mapping.debito] : 0);
      const credit = parseMoney(mapping.credito ? raw[mapping.credito] : 0);
      amount = debit === null || credit === null ? null : round2(credit - Math.abs(debit));
    }
    if (amount === null) {
      errors.push(`Fila ${row}: monto no reconocido.`);
      return;
    }
    // M-27: bancos que traen monto sin signo + columna Tipo (D/C, Débito/Crédito).
    if (mapping.monto && mapping.tipo) {
      const tipo = norm(String(raw[mapping.tipo] ?? ''));
      if (/^(d|deb|debito|debe|cargo|egreso)/.test(tipo)) amount = -Math.abs(amount);
      else if (/^(c|cred|credito|haber|abono|ingreso)/.test(tipo)) amount = Math.abs(amount);
    }
    if (amount === 0) return;
    const balance = mapping.saldo ? parseMoney(raw[mapping.saldo]) : null;
    movements.push({
      row,
      date,
      concept: String(mapping.concepto ? raw[mapping.concepto] ?? '' : '').trim().slice(0, 160),
      document: String(mapping.documento ? raw[mapping.documento] ?? '' : '').trim().slice(0, 40),
      amount,
      balance: balance === null ? null : balance,
    });
  });
  return { movements, errors };
}

/** Saldo final según el banco: el saldo de la última fila del mes, si el archivo lo trae. */
export function statementClosingBalance(movements: BankMovement[]) {
  const withBalance = movements.filter((m) => m.balance !== null);
  if (!withBalance.length) return null;
  // Algunos bancos listan del más reciente al más antiguo: entonces el saldo final es el de la primera fila.
  const descending = withBalance[0].date > withBalance[withBalance.length - 1].date;
  return (descending ? withBalance[0] : withBalance[withBalance.length - 1]).balance;
}

const dayDiff = (a: string, b: string) => Math.abs((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);

/**
 * Empareja automáticamente por monto exacto y fecha cercana (±tolerancia días), uno a uno,
 * eligiendo primero las parejas más cercanas en fecha. Con monto igual pero más lejos en
 * fecha (hasta `suggestDays`) devuelve una sugerencia para confirmar.
 */
export function autoMatch(bank: BankMovement[], book: BookMovement[], { toleranceDays = 3, suggestDays = 10 } = {}) {
  const candidates: Array<{ bankRow: number; lineId: string; diff: number }> = [];
  for (const b of bank) {
    for (const l of book) {
      if (cents(b.amount) !== cents(l.amount)) continue;
      const diff = dayDiff(b.date, l.date);
      if (diff <= suggestDays) candidates.push({ bankRow: b.row, lineId: l.lineId, diff });
    }
  }
  candidates.sort((x, y) => x.diff - y.diff || x.bankRow - y.bankRow);
  const usedBank = new Set<number>();
  const usedLine = new Set<string>();
  const pairs: Pair[] = [];
  const suggestions: Pair[] = [];
  for (const c of candidates) {
    if (usedBank.has(c.bankRow) || usedLine.has(c.lineId)) continue;
    usedBank.add(c.bankRow);
    usedLine.add(c.lineId);
    (c.diff <= toleranceDays ? pairs : suggestions).push({ bankRow: c.bankRow, lineIds: [c.lineId], kind: 'auto' });
  }
  return { pairs, suggestions };
}

/** Montos de un par: el movimiento del banco debe sumar lo mismo que las líneas elegidas. */
export function pairIsValid(pair: Pair, bank: BankMovement[], book: BookMovement[]) {
  const b = bank.find((m) => m.row === pair.bankRow);
  const lines = pair.lineIds.map((id) => book.find((l) => l.lineId === id));
  if (!b || !lines.length || lines.some((l) => !l)) return false;
  return cents(b.amount) === lines.reduce((s, l) => s + cents(l!.amount), 0);
}

export function summarize({
  bank,
  book,
  pairs,
  bankBalance,
  bookBalance,
}: {
  bank: BankMovement[];
  book: BookMovement[];
  pairs: Pair[];
  bankBalance: number;
  bookBalance: number;
}) {
  const matchedRows = new Set(pairs.map((p) => p.bankRow));
  const matchedLines = new Set(pairs.flatMap((p) => p.lineIds));
  const bankOnly = bank.filter((m) => !matchedRows.has(m.row));
  const bookOnly = book.filter((l) => !matchedLines.has(l.lineId));
  const inTransit = round2(bookOnly.reduce((s, l) => s + l.amount, 0));
  const bankOnlyTotal = round2(bankOnly.reduce((s, m) => s + m.amount, 0));
  // Banco ajustado (más lo que los libros ya tienen y el banco aún no) contra los libros.
  const adjustedBank = round2(bankBalance + inTransit);
  const unexplained = round2(adjustedBank - bookBalance);
  // Lo que no explican los movimientos «solo en el banco»: error de saldo o de archivo.
  const residual = round2(unexplained - bankOnlyTotal);
  return { bankOnly, bookOnly, inTransit, bankOnlyTotal, adjustedBank, unexplained, residual, matched: pairs.length, total: bank.length };
}

/** Cuenta de contrapartida sugerida para un movimiento que solo está en el banco. */
export function suggestCounterAccount(concept: string, amount: number, accounts: Array<{ id: string; name: string; type?: string; acceptsEntries?: boolean }>) {
  const usable = accounts.filter((a) => a.acceptsEntries !== false);
  const n = norm(concept);
  const find = (type: string, re: RegExp) => usable.find((a) => a.type === type && re.test(norm(a.name)))?.id ?? '';
  if (amount < 0 && /comision|mantenimiento|costo|cargo|transferencia|chequera|iva|estadocuenta/.test(n)) {
    return find('EXPENSE', /bancari|comision|financier/);
  }
  if (amount > 0 && /interes/.test(n)) return find('INCOME', /interes|financier/);
  return '';
}


/** M-27: perfil de banco ecuatoriano reconocido por nombre de archivo o encabezados. */
export function detectBankProfile(headers: string[], fileName = ''): string | null {
  const texto = norm(`${fileName} ${headers.join(' ')}`);
  if (/pichincha/.test(texto)) return 'Banco Pichincha';
  if (/guayaquil/.test(texto)) return 'Banco Guayaquil';
  if (/produbanco/.test(texto)) return 'Produbanco';
  if (/pacifico/.test(texto)) return 'Banco del Pacífico';
  if (/internacional/.test(texto)) return 'Banco Internacional';
  if (/bolivariano/.test(texto)) return 'Banco Bolivariano';
  return null;
}

/** Clave de regla aprendida: primeras palabras del concepto sin números. */
export function conceptRuleKey(concept: string): string {
  return norm(concept.replace(/\d+/g, ' ')).slice(0, 40);
}
