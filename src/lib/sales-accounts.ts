import { adminDb } from '@/lib/firebase-admin';
import { accountType, normalizeText, usableAccounts, type AccountData, type SalesAccounts, chooseSalesAccounts } from '@/lib/sales-accounts-core';

export * from '@/lib/sales-accounts-core';

export async function loadAccounts(companyId: string): Promise<AccountData[]> {
  const snap = await adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').get();
  return usableAccounts(snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<AccountData, 'id'>) })));
}

export async function findAccount(
  companyId: string,
  matcher: (account: AccountData) => boolean,
  fallbackType?: string
) {
  const accounts = await loadAccounts(companyId);
  const direct = accounts.find((a) => (!fallbackType || accountType(a) === fallbackType) && matcher(a));
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => accountType(account) === fallbackType) ?? null;
}

export async function serviceProductIds(companyId: string, productIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(productIds.filter(Boolean)));
  const out = new Set<string>();
  if (!ids.length) return out;
  const ref = adminDb.collection('companies').doc(companyId).collection('productos');
  const snaps = await Promise.all(ids.map((id) => ref.doc(id).get()));
  for (const s of snaps) {
    const d = s.data() || {};
    const tipo = normalizeText(String(d.tipo || d.tipo_producto || ''));
    const categoria = normalizeText(String(d.categoria_nombre || d.categoria || ''));
    if (tipo.includes('servicio') || categoria.includes('servicio')) out.add(s.id);
  }
  return out;
}

/** Cuentas por cobrar, ventas e IVA en ventas (mismos criterios para factura, notas y POS). */
export async function findSalesAccounts(companyId: string): Promise<SalesAccounts> {
  return chooseSalesAccounts(await loadAccounts(companyId));
}
