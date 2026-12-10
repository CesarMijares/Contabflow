/**
 * Saldos iniciales: convierte las filas de un Excel (código, debe, haber o saldo) en el
 * asiento de apertura del ejercicio, con revisión fila por fila.
 * Se usa igual en el navegador (vista previa) y en el servidor (validación final).
 */

export type OpeningAccount = {
  id: string;
  code: string;
  name: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

export type OpeningRowInput = {
  row: number;
  code: string;
  debe: number;
  haber: number;
  /** Cuenta elegida a mano para corregir la fila (opcional). */
  accountId?: string;
};

export type OpeningIssue = 'no-existe' | 'grupo' | 'resultado' | 'inactiva' | 'monto' | 'vacia';

export type OpeningRowReview = OpeningRowInput & {
  account: OpeningAccount | null;
  issue: OpeningIssue | null;
};

export const ISSUE_TEXT: Record<OpeningIssue, string> = {
  'no-existe': 'No existe en tu plan de cuentas',
  grupo: 'Es cuenta de grupo: usa una subcuenta',
  resultado: 'Ingresos y gastos no van en la apertura',
  inactiva: 'La cuenta está inactiva',
  monto: 'Monto inválido: pon valor en debe o en haber, no en ambos',
  vacia: 'Fila sin montos',
};

/** Diferencia máxima que se lleva a la cuenta de redondeo. */
export const MAX_ROUNDING = 1;

const round2 = (n: number) => Math.round(n * 100) / 100;

const normalizeKey = (key: string) =>
  key
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** Número en formato de Excel, «1.234,56», «1,234.56» o «(120,00)». */
export function parseAmount(value: unknown): number | null {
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

/** Lee las filas del Excel. Acepta columnas debe/haber o una sola columna saldo (negativo = haber). */
export function parseOpeningSheet(rows: Record<string, unknown>[]): { rows: OpeningRowInput[]; errors: string[] } {
  const out: OpeningRowInput[] = [];
  const errors: string[] = [];
  rows.forEach((raw, index) => {
    const row = index + 2; // fila 1 = encabezados
    const values: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) values[normalizeKey(key)] = value;
    const code = String(values.codigo ?? values.code ?? values.cuentacodigo ?? '').trim();
    const hasAny = Object.values(values).some((v) => String(v ?? '').trim() !== '');
    if (!hasAny) return;
    if (!code) {
      errors.push(`Fila ${row}: falta el código de cuenta.`);
      return;
    }
    let debe = parseAmount(values.debe ?? values.debito);
    let haber = parseAmount(values.haber ?? values.credito);
    if (values.saldo !== undefined && !values.debe && !values.haber) {
      const saldo = parseAmount(values.saldo);
      debe = saldo === null ? null : saldo > 0 ? saldo : 0;
      haber = saldo === null ? null : saldo < 0 ? -saldo : 0;
    }
    if (debe === null || haber === null) {
      out.push({ row, code, debe: NaN, haber: NaN });
      return;
    }
    // Un negativo en debe es un haber y viceversa.
    if (debe < 0) {
      haber += -debe;
      debe = 0;
    }
    if (haber < 0) {
      debe += -haber;
      haber = 0;
    }
    out.push({ row, code, debe: round2(debe), haber: round2(haber) });
  });
  return { rows: out, errors };
}

export function reviewOpeningRows(rows: OpeningRowInput[], accounts: OpeningAccount[]): OpeningRowReview[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byCode = new Map(accounts.map((a) => [a.code.trim(), a]));
  return rows.map((input) => {
    const account = (input.accountId && byId.get(input.accountId)) || byCode.get(input.code.trim()) || null;
    let issue: OpeningIssue | null = null;
    if (!Number.isFinite(input.debe) || !Number.isFinite(input.haber) || input.debe < 0 || input.haber < 0 || (input.debe > 0 && input.haber > 0)) issue = 'monto';
    else if (input.debe === 0 && input.haber === 0) issue = 'vacia';
    else if (!account) issue = 'no-existe';
    else if (account.acceptsEntries === false) issue = 'grupo';
    else if (account.isActive === false) issue = 'inactiva';
    else if (account.type === 'INCOME' || account.type === 'EXPENSE') issue = 'resultado';
    return { ...input, account, issue };
  });
}

export function openingTotals(reviewed: OpeningRowReview[]) {
  const valid = reviewed.filter((r) => !r.issue);
  const debe = round2(valid.reduce((s, r) => s + r.debe, 0));
  const haber = round2(valid.reduce((s, r) => s + r.haber, 0));
  const blocking = reviewed.filter((r) => r.issue && r.issue !== 'vacia');
  return { debe, haber, difference: round2(debe - haber), blocking: blocking.length, valid: valid.length };
}

export type OpeningLine = { accountId: string; accountCode: string; accountName: string; debe: number; haber: number; detalle: string };

/**
 * Líneas del asiento de apertura. Falla si hay filas con problemas o si la diferencia
 * supera MAX_ROUNDING; una diferencia menor va a la cuenta de redondeo.
 */
export function buildOpeningLines(
  reviewed: OpeningRowReview[],
  rounding: OpeningAccount | null
): { lines: OpeningLine[] } | { error: string } {
  const totals = openingTotals(reviewed);
  if (totals.blocking) return { error: `Hay ${totals.blocking} fila(s) con problemas.` };
  if (!totals.valid) return { error: 'El archivo no tiene saldos.' };
  const lines: OpeningLine[] = reviewed
    .filter((r) => !r.issue && r.account)
    .map((r) => ({
      accountId: r.account!.id,
      accountCode: r.account!.code,
      accountName: r.account!.name,
      debe: r.debe,
      haber: r.haber,
      detalle: `Saldo inicial (fila ${r.row})`,
    }));
  const diff = totals.difference;
  if (Math.abs(diff) > MAX_ROUNDING) {
    return { error: `No cuadra: el debe supera al haber en ${diff.toFixed(2)}.` };
  }
  if (Math.abs(diff) >= 0.01) {
    if (!rounding) return { error: `Hay una diferencia de ${diff.toFixed(2)}: elige la cuenta de redondeo.` };
    if (rounding.acceptsEntries === false || rounding.type === 'INCOME' || rounding.type === 'EXPENSE') {
      return { error: 'La cuenta de redondeo debe ser de patrimonio y aceptar movimientos.' };
    }
    lines.push({
      accountId: rounding.id,
      accountCode: rounding.code,
      accountName: rounding.name,
      debe: diff < 0 ? -diff : 0,
      haber: diff > 0 ? diff : 0,
      detalle: 'Diferencia de redondeo de saldos iniciales',
    });
  }
  return { lines };
}

/** Id fijo del asiento de apertura de un año: no puede haber dos. */
export const openingEntryId = (year: number) => `apertura-${year}`;
