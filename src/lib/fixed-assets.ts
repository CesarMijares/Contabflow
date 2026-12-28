/**
 * Activos fijos y depreciación mensual en línea recta (ítem 40).
 * Cálculo puro: lo usan la pantalla (vista previa), la API y las pruebas.
 */

export type AssetCategory = 'edificios' | 'maquinaria' | 'muebles' | 'instalaciones' | 'vehiculos' | 'computo' | 'otros';

/** Porcentaje anual máximo de depreciación deducible (Reglamento a la LORTI, art. 28). */
export const CATEGORIES: Record<AssetCategory, { label: string; maxRate: number; minYears: number; keywords: RegExp }> = {
  edificios: { label: 'Edificios e inmuebles', maxRate: 5, minYears: 20, keywords: /edific|inmueb|galpon|local|bodega/ },
  instalaciones: { label: 'Instalaciones', maxRate: 10, minYears: 10, keywords: /instalac/ },
  maquinaria: { label: 'Maquinaria y equipo', maxRate: 10, minYears: 10, keywords: /maquin|equipo(?!.*comput)/ },
  muebles: { label: 'Muebles y enseres', maxRate: 10, minYears: 10, keywords: /mueble|enser/ },
  vehiculos: { label: 'Vehículos y equipo de transporte', maxRate: 20, minYears: 5, keywords: /vehic|transporte/ },
  computo: { label: 'Equipo de cómputo y software', maxRate: 33, minYears: 3, keywords: /comput|software|informat/ },
  otros: { label: 'Otros activos', maxRate: 10, minYears: 10, keywords: /otros activ/ },
};

export const isCategory = (v: unknown): v is AssetCategory => typeof v === 'string' && v in CATEGORIES;

export type FixedAsset = {
  id: string;
  nombre: string;
  categoria: AssetCategory;
  /** AAAA-MM-DD en que empezó a usarse. */
  fechaUso: string;
  costo: number;
  residual: number;
  vidaUtilMeses: number;
  /** Depreciación ya registrada en otro sistema antes de cargarlo aquí. */
  depAcumInicial: number;
  cuentaActivoId: string;
  cuentaDepAcumId: string;
  cuentaGastoId: string;
  compraRef?: string | null;
  /** Mes (AAAA-MM) desde el que deja de depreciarse; null si sigue en uso. */
  bajaDesde?: string | null;
};

export type DepreciationRun = {
  month: string; // AAAA-MM
  entryId: string;
  status: 'POSTED' | 'REVERSED';
  items: Array<{ assetId: string; monto: number }>;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
export const lastDayOfMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

/**
 * Mes en que empieza a depreciarse: el mes en que el activo entra en uso, completo.
 * NIC 16, párr. 55: la depreciación comienza cuando el activo está disponible para su uso.
 */
export function startMonth(fechaUso: string) {
  return fechaUso.slice(0, 7);
}

export const depreciable = (a: FixedAsset) => round2(Math.max(0, a.costo - a.residual));
export const monthly = (a: FixedAsset) => (a.vidaUtilMeses > 0 ? round2(depreciable(a) / a.vidaUtilMeses) : 0);

/** Depreciación registrada en los libros por activo (corridas vigentes). */
export function postedByAsset(runs: DepreciationRun[]) {
  const map = new Map<string, number>();
  for (const run of runs) {
    if (run.status !== 'POSTED') continue;
    for (const item of run.items) map.set(item.assetId, round2((map.get(item.assetId) ?? 0) + item.monto));
  }
  return map;
}

export function assetStatus(a: FixedAsset, posted: number) {
  const acumulada = round2(a.depAcumInicial + posted);
  const valorLibros = round2(a.costo - acumulada);
  const totalmente = acumulada >= depreciable(a) - 0.005;
  return { acumulada, valorLibros, estado: a.bajaDesde ? 'baja' : totalmente ? 'depreciado' : 'depreciando' } as const;
}

/** Monto a depreciar de un activo en un mes, sin pasar del valor depreciable. */
export function monthAmount(a: FixedAsset, month: string, posted: number) {
  if (monthIndex(month) < monthIndex(startMonth(a.fechaUso))) return 0;
  if (a.bajaDesde && monthIndex(month) >= monthIndex(a.bajaDesde)) return 0;
  const pendiente = round2(depreciable(a) - a.depAcumInicial - posted);
  if (pendiente <= 0) return 0;
  return round2(Math.min(monthly(a), pendiente));
}

export type RunLine = { accountId: string; accountCode: string; accountName: string; debe: number; haber: number; detalle: string };

/**
 * Asiento de depreciación de un mes: un débito por cuenta de gasto y un crédito por cuenta
 * de depreciación acumulada. Devuelve también el detalle por activo para guardarlo.
 */
export function buildDepreciationRun(
  assets: FixedAsset[],
  runs: DepreciationRun[],
  month: string,
  accounts: Array<{ id: string; code: string; name: string }>
): { items: Array<{ assetId: string; monto: number }>; lines: RunLine[]; total: number } | { error: string } {
  if (runs.some((r) => r.month === month && r.status === 'POSTED')) return { error: `La depreciación de ${month} ya está registrada.` };
  const posted = postedByAsset(runs);
  const items = assets
    .map((a) => ({ asset: a, monto: monthAmount(a, month, posted.get(a.id) ?? 0) }))
    .filter((x) => x.monto > 0);
  if (!items.length) return { error: `No hay activos que depreciar en ${month}.` };
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const debit = new Map<string, number>();
  const credit = new Map<string, number>();
  for (const { asset, monto } of items) {
    if (!byId.has(asset.cuentaGastoId) || !byId.has(asset.cuentaDepAcumId)) {
      return { error: `«${asset.nombre}» tiene cuentas que ya no existen en el plan de cuentas.` };
    }
    debit.set(asset.cuentaGastoId, round2((debit.get(asset.cuentaGastoId) ?? 0) + monto));
    credit.set(asset.cuentaDepAcumId, round2((credit.get(asset.cuentaDepAcumId) ?? 0) + monto));
  }
  const line = (id: string, debe: number, haber: number): RunLine => {
    const acc = byId.get(id)!;
    return { accountId: id, accountCode: acc.code, accountName: acc.name, debe, haber, detalle: `Depreciación ${month}` };
  };
  const lines = [
    ...[...debit.entries()].map(([id, v]) => line(id, v, 0)),
    ...[...credit.entries()].map(([id, v]) => line(id, 0, v)),
  ].sort((a, b) => b.debe - a.debe || a.accountCode.localeCompare(b.accountCode, 'es', { numeric: true }));
  return {
    items: items.map((x) => ({ assetId: x.asset.id, monto: x.monto })),
    lines,
    total: round2(items.reduce((s, x) => s + x.monto, 0)),
  };
}

/** Valida y normaliza un activo enviado por el usuario. */
export function validateAsset(input: Record<string, unknown>): { asset: Omit<FixedAsset, 'id'> } | { error: string } {
  const text = (v: unknown) => String(v ?? '').trim();
  const num = (v: unknown) => round2(Number(v ?? 0));
  const nombre = text(input.nombre).slice(0, 120);
  const categoria = input.categoria;
  const fechaUso = text(input.fechaUso);
  const costo = num(input.costo);
  const residual = num(input.residual);
  const vidaUtilMeses = Math.round(Number(input.vidaUtilMeses ?? 0));
  const depAcumInicial = num(input.depAcumInicial);
  if (!nombre) return { error: 'El nombre es obligatorio.' };
  if (!isCategory(categoria)) return { error: 'Categoría inválida.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaUso)) return { error: 'La fecha de uso debe ser AAAA-MM-DD.' };
  if (!(costo > 0)) return { error: 'El costo debe ser mayor que cero.' };
  if (residual < 0 || residual >= costo) return { error: 'El valor residual debe ser mayor o igual a cero y menor que el costo.' };
  if (!(vidaUtilMeses >= 1 && vidaUtilMeses <= 1200)) return { error: 'La vida útil debe estar entre 1 y 1200 meses.' };
  if (depAcumInicial < 0 || depAcumInicial > round2(costo - residual)) return { error: 'La depreciación acumulada inicial no puede superar el valor depreciable.' };
  const cuentas = ['cuentaActivoId', 'cuentaDepAcumId', 'cuentaGastoId'].map((k) => text(input[k]));
  if (cuentas.some((c) => !c)) return { error: 'Elige las tres cuentas: activo, depreciación acumulada y gasto.' };
  const bajaDesde = text(input.bajaDesde) || null;
  if (bajaDesde && !/^\d{4}-\d{2}$/.test(bajaDesde)) return { error: 'La baja debe indicar un mes AAAA-MM.' };
  return {
    asset: {
      nombre,
      categoria,
      fechaUso,
      costo,
      residual,
      vidaUtilMeses,
      depAcumInicial,
      cuentaActivoId: cuentas[0],
      cuentaDepAcumId: cuentas[1],
      cuentaGastoId: cuentas[2],
      compraRef: text(input.compraRef).slice(0, 80) || null,
      bajaDesde,
    },
  };
}

/** Aviso si la vida útil es más corta que el mínimo del SRI (el exceso no es deducible). */
export function sriWarning(categoria: AssetCategory, vidaUtilMeses: number) {
  const c = CATEGORIES[categoria];
  return vidaUtilMeses < c.minYears * 12
    ? `Más rápido que el límite del SRI (${c.maxRate}% anual, mínimo ${c.minYears} años): el exceso no es deducible.`
    : null;
}

type Acc = { id: string; code: string; name: string; type?: string; acceptsEntries?: boolean; isActive?: boolean };
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Cuentas sugeridas para una categoría según los nombres del plan de cuentas. */
export function suggestAccounts(categoria: AssetCategory, accounts: Acc[]) {
  const usable = accounts.filter((a) => a.acceptsEntries !== false && a.isActive !== false);
  const kw = CATEGORIES[categoria].keywords;
  const find = (pred: (a: Acc, n: string) => boolean) => usable.find((a) => pred(a, norm(a.name)))?.id ?? '';
  return {
    cuentaActivoId: find((a, n) => a.type === 'ASSET' && kw.test(n) && !/depreciac/.test(n)),
    cuentaDepAcumId:
      find((a, n) => a.type === 'ASSET' && /depreciac.*acumul/.test(n) && kw.test(n)) || find((a, n) => a.type === 'ASSET' && /depreciac.*acumul/.test(n)),
    cuentaGastoId: find((a, n) => a.type === 'EXPENSE' && /depreciac/.test(n)),
  };
}

/** Categoría a partir del texto de un Excel («Vehículos», «computo», «edificios»…). */
export function categoryFromText(value: unknown): AssetCategory | null {
  const t = norm(String(value ?? ''));
  if (!t) return null;
  if (isCategory(t)) return t;
  const found = (Object.keys(CATEGORIES) as AssetCategory[]).find((k) => CATEGORIES[k].keywords.test(t) || norm(CATEGORIES[k].label) === t);
  return found ?? null;
}

/** Cuentas en las que se puede registrar la compra de un activo fijo (H-23): propiedad, planta y equipo, sin su depreciación. */
export function isFixedAssetAccount(a: { code?: string; name?: string; type?: string; acceptsEntries?: boolean; isActive?: boolean }) {
  if (a.type !== 'ASSET' || a.acceptsEntries === false || a.isActive === false) return false;
  const n = norm(String(a.name ?? ''));
  if (/depreciac|amortizac|acumulad|deterioro/.test(n)) return false;
  if (/^1\.?2/.test(String(a.code ?? '').trim())) return true;
  const categoria = categoryFromText(n);
  return !!categoria && categoria !== 'otros' && !/inventario|mercader|anticip|por cobrar|iva/.test(n);
}

export const categoryOfAccount = (name: unknown): AssetCategory => categoryFromText(name) ?? 'otros';


/**
 * M-28: asiento de baja o venta de un activo.
 * Debe: depreciación acumulada + cobro (si se vende) + pérdida (si valor en libros > venta).
 * Haber: costo del activo + utilidad (si venta > valor en libros). Siempre cuadra.
 */
export function buildDisposal(
  a: FixedAsset,
  posted: number,
  input: { valorVenta: number; cuentaCobroId?: string | null; cuentaResultadoId: string },
  accounts: Array<{ id: string; code: string; name: string }>
): { lines: RunLine[]; acumulada: number; valorLibros: number; resultado: number } | { error: string } {
  if (a.bajaDesde) return { error: 'El activo ya está dado de baja.' };
  const valorVenta = round2(Number(input.valorVenta) || 0);
  if (valorVenta < 0) return { error: 'El valor de venta no puede ser negativo.' };
  if (valorVenta > 0 && !input.cuentaCobroId) return { error: 'Elige la cuenta donde entra el cobro de la venta.' };
  const byId = new Map(accounts.map((x) => [x.id, x]));
  const need = [a.cuentaActivoId, a.cuentaDepAcumId, input.cuentaResultadoId, ...(valorVenta > 0 ? [input.cuentaCobroId!] : [])];
  for (const id of need) if (!byId.has(id)) return { error: 'Una de las cuentas elegidas no existe o no acepta asientos.' };
  const acumulada = round2(a.depAcumInicial + posted);
  const valorLibros = round2(a.costo - acumulada);
  const resultado = round2(valorVenta - valorLibros);
  const line = (id: string, debe: number, haber: number, detalle: string): RunLine => ({
    accountId: id, accountCode: byId.get(id)!.code, accountName: byId.get(id)!.name, debe, haber, detalle,
  });
  const lines: RunLine[] = [];
  if (acumulada > 0) lines.push(line(a.cuentaDepAcumId, acumulada, 0, `Baja de ${a.nombre}: depreciación acumulada`));
  if (valorVenta > 0) lines.push(line(input.cuentaCobroId!, valorVenta, 0, `Venta de ${a.nombre}`));
  if (resultado < 0) lines.push(line(input.cuentaResultadoId, -resultado, 0, `Pérdida en baja de ${a.nombre}`));
  lines.push(line(a.cuentaActivoId, 0, round2(a.costo), `Baja de ${a.nombre}: costo`));
  if (resultado > 0) lines.push(line(input.cuentaResultadoId, 0, resultado, `Utilidad en venta de ${a.nombre}`));
  return { lines, acumulada, valorLibros, resultado };
}
