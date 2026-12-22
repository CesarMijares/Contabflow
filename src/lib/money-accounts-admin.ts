import { adminDb } from '@/lib/firebase-admin';
import { getByIds, whereIn } from '@/lib/firestore-batches';
import { HttpError } from '@/lib/http-error';
import {
  cuentaSugerida,
  opcionesDinero,
  resolverCuenta,
  USOS,
  type CuentaDinero,
  type MapaUsos,
  type OpcionDinero,
  type UsoId,
} from '@/lib/money-accounts';
import type { AccountData } from '@/lib/sales-accounts-core';

/** Lectura de las cuentas de dinero (O-26). Usos: config/cuentas_dinero, por id de cuenta contable. */

const empresa = (companyId: string) => adminDb.collection('companies').doc(companyId);
export const cuentasRef = (companyId: string) => empresa(companyId).collection('cuentas_dinero');
export const usosRef = (companyId: string) => empresa(companyId).collection('config').doc('cuentas_dinero');

export async function loadMoneyAccounts(companyId: string) {
  const [planSnap, regSnap, usosSnap] = await Promise.all([
    empresa(companyId).collection('chart_of_accounts').get(),
    cuentasRef(companyId).get(),
    usosRef(companyId).get(),
  ]);
  const plan = planSnap.docs.map((d) => ({ ...(d.data() as Omit<AccountData, 'id'>), id: d.id }) as AccountData);
  const registradas = regSnap.docs.map((d) => ({ ...(d.data() as Omit<CuentaDinero, 'id'>), id: d.id }) as CuentaDinero);
  const usos = (usosSnap.data()?.usos ?? {}) as MapaUsos;
  return { plan, registradas, usos, opciones: opcionesDinero(plan, registradas) };
}

/** Para las pantallas: opciones y usos asignados. */
export async function moneyAccountsForScreen(companyId: string) {
  const { opciones, usos } = await loadMoneyAccounts(companyId);
  return { opciones, usos };
}

/** Cuentas de caja y bancos, con la sugerida de cada uso conectado. */
export function sugeridasPorUso(opciones: OpcionDinero[], usos: MapaUsos) {
  return Object.fromEntries(USOS.filter((u) => u.conectado).map((u) => [u.id, cuentaSugerida(opciones, usos, u.id, u.id === 'efectivo' ? 'efectivo' : undefined)?.id ?? '']));
}

/** Cuenta contable de una operación; lanza un 400 con el motivo si no hay o la elegida no sirve. */
export async function moneyAccountFor(companyId: string, uso: UsoId, metodo: string, elegida?: unknown): Promise<OpcionDinero> {
  const { opciones, usos } = await loadMoneyAccounts(companyId);
  const r = resolverCuenta(opciones, usos, uso, metodo, String(elegida ?? '').trim());
  if ('error' in r) throw new HttpError(r.error, 400);
  return r.cuenta;
}

/** Cuenta para el asiento de pago de impuestos, o null (el llamador dice qué falta). */
export async function taxPaymentAccount(companyId: string) {
  const { opciones, usos } = await loadMoneyAccounts(companyId);
  return cuentaSugerida(opciones, usos, 'sri');
}

/** Saldo en libros (debe − haber) por cuenta contable; sin borradores y, si se pide, hasta una fecha. */
export async function bookBalances(companyId: string, accountIds: string[], hasta?: string) {
  const ref = empresa(companyId);
  const lines = await whereIn(ref.collection('journal_lines'), 'accountId', accountIds);
  const entries = new Map((await getByIds(ref.collection('journal_entries'), lines.map((l) => String(l.data().entryId ?? '')))).map((d) => [d.id, d.data()!]));
  const cents = new Map<string, number>(accountIds.map((id) => [id, 0]));
  for (const l of lines) {
    const line = l.data();
    const entry = entries.get(String(line.entryId ?? ''));
    if (!entry || !['POSTED', 'REVERSED'].includes(String(entry.status ?? 'POSTED'))) continue;
    if (hasta && String(entry.date ?? '') > hasta) continue;
    const id = String(line.accountId);
    cents.set(id, (cents.get(id) ?? 0) + Math.round((Number(line.debe) || 0) * 100) - Math.round((Number(line.haber) || 0) * 100));
  }
  return new Map([...cents].map(([id, c]) => [id, c / 100]));
}
