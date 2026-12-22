/** Selección de cuentas de ventas sin Firestore (se prueba sola). La lectura del plan está en sales-accounts.ts. */
/**
 * Cuentas contables que usan la factura, las notas de crédito y de débito y el POS.
 *
 * Antes se elegía «la primera cuenta cuyo nombre diga ventas o ingresos», sin mirar el tipo: con un
 * plan de cuentas como el del SRI, la primera era «IVA en ventas por pagar» (un pasivo) y las ventas
 * se registraban ahí (hallazgo H-15 del plan de pruebas). Ahora cada papel exige su tipo de cuenta,
 * descarta los nombres que lo contradicen y separa las ventas por tarifa de IVA cuando el plan de
 * cuentas lo permite.
 */

export type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
  systemKey?: string;
};

export const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const nameOf = (a: AccountData) => normalizeText(String(a.name || ''));
const codeOf = (a: AccountData) => String(a.code ?? a.id ?? '');

/** Tipo de la cuenta; si no lo tiene, se deduce del primer dígito del código (1 activo, 2 pasivo, 4 ingreso…). */
export function accountType(a: AccountData): string {
  if (a.type) return a.type;
  const first = codeOf(a).trim().charAt(0);
  return ({ '1': 'ASSET', '2': 'LIABILITY', '3': 'EQUITY', '4': 'INCOME', '5': 'EXPENSE', '6': 'EXPENSE' } as Record<string, string>)[first] ?? '';
}

/** Cuentas activas que aceptan movimientos, ordenadas por código (el orden ya no decide el tipo). */
export function usableAccounts(accounts: AccountData[]) {
  return accounts
    .filter((a) => a.isActive !== false && a.acceptsEntries !== false)
    .sort((a, b) => codeOf(a).localeCompare(codeOf(b), 'es', { numeric: true }));
}

export type IvaRate = '0' | '5' | '15';

/** Tarifa que indica el nombre de una cuenta de ventas («Ventas tarifa 15%», «Ventas 0 %»…), o null. */
export function rateFromName(name: string): IvaRate | null {
  const n = normalizeText(name);
  if (/(^|[^0-9.,])15\s*%|tarifa\s*15\b|\b15\s*por\s*ciento/.test(n)) return '15';
  if (/(^|[^0-9.,])5\s*%|tarifa\s*5\b|\b5\s*por\s*ciento/.test(n)) return '5';
  if (/(^|[^0-9.,])0\s*%|tarifa\s*0\b|tarifa\s*cero|\bexent|no\s*objeto/.test(n)) return '0';
  return null;
}

/** Tarifa de IVA de una línea (por porcentaje); las que no son 0 ni 5 van con la general. */
export function rateOfLine(tarifaIva: unknown): IvaRate {
  const t = Number(tarifaIva) || 0;
  if (t <= 0) return '0';
  if (Math.abs(t - 5) < 0.001) return '5';
  return '15';
}

const NO_ES_VENTA = ['devoluc', 'descuento', 'otros ingresos', 'interes', 'costo'];

export type SalesAccounts = {
  receivable: AccountData | null;
  iva: AccountData | null;
  /** Cuenta de ventas general (la que se usa cuando no hay una para la tarifa o el servicio). */
  sales: AccountData | null;
  byRate: Record<IvaRate, AccountData | null>;
  services: AccountData | null;
  returns: AccountData | null;
  otherIncome: AccountData | null;
};

/** Elige las cuentas de ventas de un plan de cuentas. Función pura: se prueba sin Firestore. */
export function chooseSalesAccounts(all: AccountData[]): SalesAccounts {
  const accounts = usableAccounts(all);
  const of = (type: string) => accounts.filter((a) => accountType(a) === type);
  const income = of('INCOME');
  const has = (a: AccountData, words: string[]) => words.some((w) => nameOf(a).includes(w));

  const receivable =
    of('ASSET').find((a) => nameOf(a).includes('cuentas por cobrar') && !has(a, ['anticipo', 'provision', 'incobrable', 'emplead'])) ??
    of('ASSET').find((a) => nameOf(a).includes('clientes') && !has(a, ['anticipo', 'provision', 'incobrable'])) ??
    null;

  const ivaCandidates = of('LIABILITY').filter(
    (a) => nameOf(a).includes('iva') && !has(a, ['retenc', 'compra', 'credito tributario', 'liquidacion', 'sri'])
  );
  const iva =
    ivaCandidates.find((a) => has(a, ['venta', 'cobrad'])) ??
    ivaCandidates.find((a) => nameOf(a).includes('pagar')) ??
    null;

  const ventas = income.filter((a) => !has(a, NO_ES_VENTA));
  const byRate: Record<IvaRate, AccountData | null> = { '0': null, '5': null, '15': null };
  for (const a of ventas) {
    if (!nameOf(a).includes('venta')) continue;
    const r = rateFromName(String(a.name || ''));
    if (r && !byRate[r]) byRate[r] = a;
  }
  const services = ventas.find((a) => nameOf(a).includes('servicio')) ?? null;
  const sales =
    ventas.find((a) => nameOf(a).includes('venta') && !rateFromName(String(a.name || ''))) ??
    byRate['15'] ??
    ventas.find((a) => has(a, ['venta', 'ingreso'])) ??
    byRate['0'] ??
    byRate['5'] ??
    ventas[0] ??
    null;

  return {
    receivable,
    iva,
    sales,
    byRate,
    services,
    returns: income.find((a) => has(a, ['devoluc', 'descuento'])) ?? null,
    otherIncome: income.find((a) => has(a, ['otros ingresos']) || (nameOf(a).includes('interes') && has(a, ['ganad', 'cobrad']))) ?? null,
  };
}

export type SalesLineInput = { base: unknown; tarifaIva: unknown; esServicio?: boolean };

/** Cuenta de ventas de una línea: servicio → cuenta de servicios; si no, la de su tarifa; si no, la general. */
export function salesAccountFor(accounts: SalesAccounts, line: SalesLineInput): AccountData | null {
  if (line.esServicio && accounts.services) return accounts.services;
  return accounts.byRate[rateOfLine(line.tarifaIva)] ?? accounts.sales;
}

/**
 * Reparte la base de un documento entre sus cuentas de ventas. Devuelve centavos por cuenta, en el orden
 * en que aparecen, y siempre suma exactamente `totalBaseCents`: la diferencia de redondeo va a la mayor.
 */
export function splitSalesBase(
  accounts: SalesAccounts,
  lines: SalesLineInput[],
  totalBaseCents: number
): { account: AccountData; cents: number }[] {
  const groups = new Map<string, { account: AccountData; cents: number }>();
  for (const line of lines) {
    const account = salesAccountFor(accounts, line);
    if (!account) continue;
    const cents = Math.round((Number(line.base) || 0) * 100);
    const g = groups.get(account.id);
    if (g) g.cents += cents;
    else groups.set(account.id, { account, cents });
  }
  const out = Array.from(groups.values()).filter((g) => g.cents !== 0);
  if (!out.length) return accounts.sales && totalBaseCents ? [{ account: accounts.sales, cents: totalBaseCents }] : [];
  const diff = totalBaseCents - out.reduce((s, g) => s + g.cents, 0);
  if (diff !== 0) out.reduce((max, g) => (Math.abs(g.cents) > Math.abs(max.cents) ? g : max), out[0]).cents += diff;
  return out;
}

/** Ids de los productos de servicio (por su tipo o su categoría) entre los usados en un documento. */
/**
 * ¿El producto es un servicio? (H-17) Un servicio no lleva stock y su venta va a «Prestación de servicios».
 * Manda el campo «tipo» de la ficha. Los productos anteriores no lo tienen: cuenta una categoría que EMPIECE por «Servicio»: «Repuestos y servicios» o «Autoservicio»
 * pueden ser mercadería, y ahí el control de stock se mantiene.
 */
export function isServiceProduct(product: Record<string, unknown> | null | undefined): boolean {
  const tipo = normalizeText(String(product?.tipo || product?.tipo_producto || '')).trim();
  if (tipo) return /^servicios?\b/.test(tipo);
  const categoria = normalizeText(String(product?.categoria_nombre || product?.categoria || '')).trim();
  return /^servicios?\b/.test(categoria);
}
