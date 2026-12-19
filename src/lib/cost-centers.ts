/**
 * Centros de costo (ítem 42): catálogo, validación de líneas de asiento y Estado de
 * Resultados por centro. Cálculo puro para la API, la pantalla y las pruebas.
 */

export type CostCenter = { id: string; code: string; name: string; active: boolean };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function validateCenterInput(input: Record<string, unknown>): { center: Omit<CostCenter, 'id'> } | { error: string } {
  const code = String(input.code ?? '').trim().toUpperCase();
  const name = String(input.name ?? '').trim().slice(0, 80);
  if (!/^[A-Z0-9_-]{1,12}$/.test(code)) return { error: 'El código debe tener de 1 a 12 letras, números, guion o guion bajo.' };
  if (!name) return { error: 'El nombre es obligatorio.' };
  return { center: { code, name, active: input.active === undefined ? true : Boolean(input.active) } };
}

/* ---------- Centro por defecto en ventas y compras (ítem 65) ---------- */

export type CenterKind = 'sales' | 'purchases';
export type CenterDefaults = Record<CenterKind, string>;

/** El id si el centro existe y está activo; si no, ''. */
export function usableCenter(centers: CostCenter[], id: unknown): string {
  const value = String(id ?? '').trim();
  return value && centers.some((c) => c.id === value && c.active) ? value : '';
}

/**
 * Centro que lleva un documento que el usuario está guardando (factura, POS, compra de gasto).
 * Sin valor (undefined/null) = el de por defecto; '' = sin centro a propósito.
 */
export function centerForDocument(
  centers: CostCenter[],
  defaults: CenterDefaults,
  kind: CenterKind,
  requested: unknown,
  required: boolean
): { id: string } | { error: string } {
  let id: string;
  if (requested === undefined || requested === null) id = usableCenter(centers, defaults[kind]);
  else {
    const value = String(requested).trim();
    if (value && !usableCenter(centers, value)) {
      const center = centers.find((c) => c.id === value);
      return { error: center ? `El centro de costo ${center.code} está inactivo.` : 'El centro de costo elegido no existe.' };
    }
    id = value;
  }
  if (!id && required) return { error: 'Tu empresa exige centro de costo en ingresos y gastos: elige uno.' };
  return { id };
}

/**
 * Centro para un asiento automático (autorización del SRI): nunca bloquea. Usa el pedido si
 * sigue activo; si no hay pedido, el de por defecto; si nada sirve, sin centro.
 */
export function centerForPosting(centers: CostCenter[], defaults: CenterDefaults, kind: CenterKind, requested: unknown): string {
  if (requested !== undefined && requested !== null) return usableCenter(centers, requested);
  return usableCenter(centers, defaults[kind]);
}

type LineIn = { accountId: string; centroCostoId?: string | null };

/**
 * Deja el centro solo en líneas de ingresos y gastos, verifica que exista y esté activo, y
 * si la empresa lo exige, que toda línea de resultados lo tenga.
 */
export function applyCostCenters<T extends LineIn>(
  lines: T[],
  accountTypes: Map<string, string>,
  centers: CostCenter[],
  required: boolean
): { lines: T[] } | { error: string } {
  const byId = new Map(centers.map((c) => [c.id, c]));
  const out: T[] = [];
  for (const [i, line] of lines.entries()) {
    const type = accountTypes.get(line.accountId);
    const isResult = type === 'INCOME' || type === 'EXPENSE';
    const id = String(line.centroCostoId ?? '').trim();
    if (!isResult) {
      out.push({ ...line, centroCostoId: '' });
      continue;
    }
    if (!id) {
      if (required) return { error: `La línea ${i + 1} es de ingresos o gastos y necesita centro de costo.` };
      out.push({ ...line, centroCostoId: '' });
      continue;
    }
    const center = byId.get(id);
    if (!center) return { error: `La línea ${i + 1} usa un centro de costo que no existe.` };
    if (!center.active) return { error: `El centro de costo ${center.code} está inactivo.` };
    out.push({ ...line, centroCostoId: id });
  }
  return { lines: out };
}

export type ReportAccount = { id: string; code: string; name: string; type?: string };
export type ReportEntry = { id: string; date?: string; status?: string; reference?: { module?: string; operationId?: string } | null };
export type ReportLine = { entryId: string; accountId?: string; accountCode?: string; debe?: number | string; haber?: number | string; centroCostoId?: string | null };

export const SIN_CENTRO = '__sin_centro__';

/** Un asiento revertido cuenta (su reverso lo anula); el cierre del ejercicio no es resultado. */
function countedEntries(entries: ReportEntry[]) {
  const closing = new Set(entries.filter((e) => e.reference?.module === 'cierre').map((e) => e.id));
  for (const e of entries) if (e.reference?.module === 'reversal' && e.reference.operationId && closing.has(e.reference.operationId)) closing.add(e.id);
  return new Map(
    entries.filter((e) => ['POSTED', 'REVERSED'].includes(e.status ?? 'POSTED') && !closing.has(e.id)).map((e) => [e.id, e])
  );
}

/**
 * Estado de Resultados por centro: por cada cuenta de ingresos o gastos, el monto de cada
 * centro, lo registrado sin centro y el total. Ingresos positivos; gastos positivos.
 */
export function costCenterReport({
  accounts,
  entries,
  lines,
  centers,
  from,
  to,
}: {
  accounts: ReportAccount[];
  entries: ReportEntry[];
  lines: ReportLine[];
  centers: CostCenter[];
  from: string;
  to: string;
}) {
  const counted = countedEntries(entries);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const centerIds = new Set(centers.map((c) => c.id));
  const cells = new Map<string, Map<string, number>>(); // cuenta → centro → monto

  for (const line of lines) {
    const entry = counted.get(line.entryId);
    if (!entry?.date || entry.date < from || entry.date > to) continue;
    const account = (line.accountId && byId.get(line.accountId)) || (line.accountCode && byCode.get(line.accountCode));
    if (!account || (account.type !== 'INCOME' && account.type !== 'EXPENSE')) continue;
    const debe = Number(line.debe ?? 0) || 0;
    const haber = Number(line.haber ?? 0) || 0;
    const amount = account.type === 'INCOME' ? haber - debe : debe - haber;
    const center = line.centroCostoId && centerIds.has(line.centroCostoId) ? line.centroCostoId : SIN_CENTRO;
    const row = cells.get(account.id) ?? new Map<string, number>();
    row.set(center, (row.get(center) ?? 0) + amount);
    cells.set(account.id, row);
  }

  // Centros inactivos sin movimientos en el rango no ocupan columna.
  const used = new Set([...cells.values()].flatMap((row) => [...row.entries()].filter(([, v]) => Math.abs(v) >= 0.005).map(([k]) => k)));
  const visible = centers.filter((c) => c.active || used.has(c.id));
  const columns = [...visible.map((c) => c.id), SIN_CENTRO];
  const rows = [...cells.entries()]
    .map(([accountId, row]) => {
      const account = byId.get(accountId)!;
      const byCenter = Object.fromEntries(columns.map((c) => [c, round2(row.get(c) ?? 0)]));
      return { accountId, code: account.code, name: account.name, type: account.type as 'INCOME' | 'EXPENSE', byCenter, total: round2([...row.values()].reduce((s, v) => s + v, 0)) };
    })
    .filter((r) => Math.abs(r.total) >= 0.005 || Object.values(r.byCenter).some((v) => Math.abs(v) >= 0.005))
    .sort((a, b) => (a.type === b.type ? a.code.localeCompare(b.code, 'es', { numeric: true }) : a.type === 'INCOME' ? -1 : 1));

  const sum = (type: 'INCOME' | 'EXPENSE', col: string) => round2(rows.filter((r) => r.type === type).reduce((s, r) => s + (r.byCenter[col] ?? 0), 0));
  const totals = Object.fromEntries(
    [...columns, 'total'].map((col) => {
      const incomes = col === 'total' ? round2(rows.filter((r) => r.type === 'INCOME').reduce((s, r) => s + r.total, 0)) : sum('INCOME', col);
      const expenses = col === 'total' ? round2(rows.filter((r) => r.type === 'EXPENSE').reduce((s, r) => s + r.total, 0)) : sum('EXPENSE', col);
      return [col, { incomes, expenses, result: round2(incomes - expenses) }];
    })
  );
  return { columns: [...visible.map((c) => ({ id: c.id, code: c.code, name: c.name })), { id: SIN_CENTRO, code: '', name: 'Sin centro' }], rows, totals };
}
