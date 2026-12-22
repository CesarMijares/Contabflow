import { closingEntryIds, countsInBooks, type CloseEntry, type CloseLine } from './fiscal-year-close';

/**
 * Ingresos y gastos por mes (AAAA-MM), en centavos, con las mismas reglas del Estado de Resultados:
 * solo cuentas INCOME y EXPENSE, sin borradores ni asientos de cierre (H-24).
 */
export function monthlyResults(accounts: { id: string; code?: string; type?: string }[], entries: CloseEntry[], lines: CloseLine[]) {
  const cierre = closingEntryIds(entries);
  const mesDe = new Map(entries.filter((e) => e.date && countsInBooks(e.status) && !cierre.has(e.id)).map((e) => [e.id, String(e.date).slice(0, 7)]));
  const porId = new Map(accounts.map((a) => [a.id, a]));
  const porCodigo = new Map(accounts.map((a) => [a.code, a]));
  const meses = new Map<string, { incomeCents: number; expensesCents: number }>();
  for (const l of lines) {
    const mes = mesDe.get(l.entryId);
    const cuenta = (l.accountId && porId.get(l.accountId)) || (l.accountCode && porCodigo.get(l.accountCode)) || null;
    if (!mes || !cuenta) continue;
    const neto = Math.round((Number(l.haber ?? 0) || 0) * 100) - Math.round((Number(l.debe ?? 0) || 0) * 100);
    const m = meses.get(mes) ?? { incomeCents: 0, expensesCents: 0 };
    if (cuenta.type === 'INCOME') m.incomeCents += neto;
    else if (cuenta.type === 'EXPENSE') m.expensesCents -= neto;
    else continue;
    meses.set(mes, m);
  }
  return meses;
}
