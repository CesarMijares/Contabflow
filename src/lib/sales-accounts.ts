import { adminDb } from '@/lib/firebase-admin';

/** Cuentas contables que usan la factura y la nota de crédito. */

export type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

export const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export async function findAccount(
  companyId: string,
  matcher: (account: AccountData) => boolean,
  fallbackType?: string
) {
  const snap = await adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').get();

  const accounts: AccountData[] = snap.docs
    .map((item) => ({ id: item.id, ...(item.data() as Omit<AccountData, 'id'>) }))
    .filter((account) => account.isActive !== false && account.acceptsEntries !== false);

  const direct = accounts.find(matcher);
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => account.type === fallbackType) ?? null;
}

/** Cuentas por cobrar, ventas e IVA en ventas (mismos criterios que la factura). */
export async function findSalesAccounts(companyId: string) {
  const [receivable, sales, iva] = await Promise.all([
    findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('cuentas por cobrar') || name.includes('clientes');
      },
      'ASSET'
    ),
    findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('ventas') || name.includes('ingresos');
      },
      'INCOME'
    ),
    findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('iva') && (name.includes('venta') || name.includes('pagar'));
      },
      'LIABILITY'
    ),
  ]);
  return { receivable, sales, iva };
}
