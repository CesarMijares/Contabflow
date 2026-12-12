/**
 * Kardex de inventario por promedio ponderado (ítem 59, prototipo p59 aprobado). Funciones puras.
 *
 * Reglas:
 * - Cada producto guarda su existencia (cantidad), su valor (kardex_valor, 2 decimales) y su costo
 *   promedio (costo_promedio, 4 decimales) = valor / cantidad.
 * - Las entradas por compra entran a su costo y recalculan el promedio.
 * - Las salidas (venta, POS, merma, consumo) salen al costo promedio del momento.
 * - Una devolución entra al MISMO costo con que salió; anular una compra la saca a su costo.
 * - Si la existencia llega a cero, la salida se lleva todo el valor que quedaba (sin centavos huérfanos).
 * - Stock negativo (factura que el SRI ya autorizó sin existencia): sale al último costo promedio
 *   conocido; el valor puede quedar negativo hasta que entre mercadería.
 */

export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const r4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;
const qty = (n: number) => Math.round((Number(n) || 0) * 1e6) / 1e6;

export type KardexState = { cantidad: number; valor: number; costo: number };

export const MOVEMENT_TYPES = [
  'saldo_inicial',
  'compra',
  'compra_anulada',
  'venta',
  'venta_liberada',
  'devolucion_venta',
  'pos',
  'produccion_consumo',
  'produccion_ingreso',
  'ajuste_entrada',
  'ajuste_salida',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  saldo_inicial: 'Saldo inicial',
  compra: 'Compra',
  compra_anulada: 'Compra anulada',
  venta: 'Factura',
  venta_liberada: 'Factura no autorizada (vuelve al stock)',
  devolucion_venta: 'Nota de crédito (devolución)',
  pos: 'Nota de venta POS',
  produccion_consumo: 'Producción: consumo',
  produccion_ingreso: 'Producción: producto terminado',
  ajuste_entrada: 'Ajuste de inventario (alta)',
  ajuste_salida: 'Ajuste de inventario (baja)',
};

/** Tipos cuya salida es costo de ventas (y cuya devolución lo reduce). */
export const SALE_TYPES: MovementType[] = ['venta', 'pos', 'devolucion_venta', 'venta_liberada'];

export const ADJUSTMENT_REASONS = {
  salida: ['Merma o deterioro', 'Diferencia en conteo físico', 'Producto dañado', 'Consumo interno', 'Otro'],
  entrada: ['Diferencia en conteo físico', 'Producto encontrado', 'Otro'],
} as const;

/** Estado del Kardex a partir del documento del producto. */
export function stateOf(product: Record<string, any> | undefined | null): KardexState {
  const cantidad = qty(Number(product?.cantidad) || 0);
  const costoGuardado = Number(product?.costo_promedio);
  const costo = Number.isFinite(costoGuardado) && costoGuardado > 0 ? r4(costoGuardado) : r4(Number(product?.precio_compra_unitario) || 0);
  const valorGuardado = product?.kardex_valor;
  const valor = typeof valorGuardado === 'number' ? r2(valorGuardado) : r2(Math.max(cantidad, 0) * costo);
  return { cantidad, valor, costo };
}

/** Costo promedio del estado; si no hay existencia positiva, el último conocido. */
export function averageCost(s: KardexState) {
  return s.cantidad > 0 && s.valor > 0 ? r4(s.valor / s.cantidad) : s.costo;
}

export type Step = { state: KardexState; cantidad: number; costo: number; total: number };

function settle(cantidad: number, valor: number, costoPrevio: number): KardexState {
  const c = qty(cantidad);
  const v = r2(valor);
  return { cantidad: c, valor: c === 0 ? 0 : v, costo: c > 0 && v > 0 ? r4(v / c) : costoPrevio };
}

/** Entrada a un costo dado (compra, devolución, ajuste de alta, saldo inicial, producto terminado). */
export function entryAt(s: KardexState, cantidad: number, costoUnitario: number, totalExacto?: number): Step {
  const q = qty(cantidad);
  if (!(q > 0)) throw new Error('La cantidad de la entrada debe ser mayor que cero.');
  const costo = r4(costoUnitario);
  const total = totalExacto !== undefined ? r2(totalExacto) : r2(q * costo);
  return { state: settle(s.cantidad + q, s.valor + total, costo), cantidad: q, costo, total };
}

/** Salida al costo promedio (venta, POS, merma, consumo). */
export function exitAtAverage(s: KardexState, cantidad: number): Step {
  const q = qty(cantidad);
  if (!(q > 0)) throw new Error('La cantidad de la salida debe ser mayor que cero.');
  const costo = averageCost(s);
  const restante = qty(s.cantidad - q);
  // Si se vacía, se lleva todo el valor que quedaba: el saldo queda en cero exacto.
  const total = restante === 0 ? r2(s.valor) : r2(q * costo);
  return { state: settle(restante, s.valor - total, costo), cantidad: q, costo, total };
}

/** Salida a un costo dado (anular una compra, revertir una devolución). */
export function exitAt(s: KardexState, cantidad: number, costoUnitario: number, totalExacto?: number): Step {
  const q = qty(cantidad);
  if (!(q > 0)) throw new Error('La cantidad de la salida debe ser mayor que cero.');
  const costo = r4(costoUnitario);
  const total = totalExacto !== undefined ? r2(totalExacto) : r2(q * costo);
  return { state: settle(s.cantidad - q, s.valor - total, s.costo), cantidad: q, costo, total };
}

/** Campos del producto que guardan el estado del Kardex. */
export function productFields(s: KardexState) {
  return { cantidad: s.cantidad, kardex_valor: s.valor, costo_promedio: s.costo };
}

export type KardexMovement = {
  productoId: string;
  productoNombre: string;
  codigo: string;
  tipo: MovementType;
  fecha: string;
  documento: string;
  detalle: string;
  origen: { module: string; id: string };
  entrada: { cantidad: number; costo: number; total: number } | null;
  salida: { cantidad: number; costo: number; total: number } | null;
  saldo: { cantidad: number; costo: number; valor: number };
  journalEntryId?: string | null;
};

const ENTRADAS: MovementType[] = ['saldo_inicial', 'compra', 'venta_liberada', 'devolucion_venta', 'produccion_ingreso', 'ajuste_entrada'];
export const isEntry = (t: MovementType) => ENTRADAS.includes(t);

export function buildMovement(
  product: { id: string; nombre?: string; codigo?: string },
  tipo: MovementType,
  step: Step,
  info: { fecha: string; documento: string; detalle?: string; origen: { module: string; id: string }; journalEntryId?: string | null }
): KardexMovement {
  const linea = { cantidad: step.cantidad, costo: step.costo, total: step.total };
  return {
    productoId: product.id,
    productoNombre: String(product.nombre ?? ''),
    codigo: String(product.codigo ?? ''),
    tipo,
    fecha: info.fecha,
    documento: info.documento,
    detalle: info.detalle ?? '',
    origen: info.origen,
    entrada: isEntry(tipo) ? linea : null,
    salida: isEntry(tipo) ? null : linea,
    saldo: { cantidad: step.state.cantidad, costo: step.state.costo, valor: step.state.valor },
    journalEntryId: info.journalEntryId ?? null,
  };
}

export type ValuationRow = {
  productoId: string;
  codigo: string;
  nombre: string;
  cantidad: number;
  costo: number;
  valor: number;
  minimo: number | null;
  estado: 'normal' | 'bajo_minimo' | 'agotado' | 'negativo';
};

export function valuationRow(id: string, p: Record<string, any>): ValuationRow {
  const s = stateOf(p);
  const minimo = Number.isFinite(Number(p.stock_minimo)) && p.stock_minimo !== null && p.stock_minimo !== '' ? Number(p.stock_minimo) : null;
  const estado = s.cantidad < 0 ? 'negativo' : s.cantidad === 0 ? 'agotado' : minimo !== null && s.cantidad < minimo ? 'bajo_minimo' : 'normal';
  return {
    productoId: id,
    codigo: String(p.codigo_principal ?? ''),
    nombre: String(p.nombre ?? ''),
    cantidad: s.cantidad,
    costo: s.costo,
    valor: s.valor,
    minimo,
    estado,
  };
}

/** Costo inicial sugerido al activar: costo promedio guardado o último precio de compra. */
export function suggestedInitialCost(p: Record<string, any>): { costo: number | null; origen: string } {
  const prom = Number(p.costo_promedio);
  if (Number.isFinite(prom) && prom > 0) return { costo: r4(prom), origen: 'Costo promedio guardado' };
  const ultimo = Number(p.ultimo_precio_compra ?? p.precio_compra_unitario);
  if (Number.isFinite(ultimo) && ultimo > 0) {
    return { costo: r4(ultimo), origen: p.ultima_compra_at ? `Última compra (${String(p.ultima_compra_at).slice(0, 10)})` : 'Último precio de compra' };
  }
  return { costo: null, origen: 'Sin compras: escríbelo' };
}

/** Diferencia entre el valor del Kardex y la cuenta Inventario; positivo = la cuenta tiene más. */
export function reconciliation(kardexTotal: number, inventarioContable: number) {
  const diferencia = r2(inventarioContable - kardexTotal);
  return { kardex: r2(kardexTotal), contable: r2(inventarioContable), diferencia, cuadra: Math.abs(diferencia) < 0.01 };
}

/** CSV del Kardex de un producto (punto y coma; sin fórmulas de Excel). */
export function kardexCsv(rows: KardexMovement[]) {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const n = (v: number | undefined, d: number) => (v === undefined ? '' : v.toFixed(d).replace('.', ','));
  const cab = ['Fecha', 'Documento', 'Detalle', 'Entrada cant.', 'Entrada c. unit.', 'Entrada total', 'Salida cant.', 'Salida c. unit.', 'Salida total', 'Saldo cant.', 'Saldo c. prom.', 'Saldo total'];
  const lineas = rows.map((m) =>
    [
      m.fecha,
      m.documento,
      m.detalle,
      m.entrada ? String(m.entrada.cantidad) : '',
      n(m.entrada?.costo, 4),
      n(m.entrada?.total, 2),
      m.salida ? String(m.salida.cantidad) : '',
      n(m.salida?.costo, 4),
      n(m.salida?.total, 2),
      String(m.saldo.cantidad),
      n(m.saldo.costo, 4),
      n(m.saldo.valor, 2),
    ]
      .map(esc)
      .join(';')
  );
  return [cab.join(';'), ...lineas].join('\n');
}

export type MoveOp = {
  tipo: MovementType;
  cantidad: number;
  /** Costo unitario: obligatorio en entradas por compra, saldo inicial y ajustes de alta; en salidas, si se da, sale a ese costo. */
  costo?: number;
  /** Total exacto (devoluciones al costo con que salió). */
  total?: number;
  fecha: string;
  documento: string;
  detalle?: string;
  origen: { module: string; id: string };
};

/**
 * Aplica en orden los movimientos de un producto. Devuelve los campos a guardar en el producto,
 * los movimientos a escribir y cada paso (para saber el costo de cada salida).
 */
export function planMoves(product: { id: string; data: Record<string, any> | undefined | null }, ops: MoveOp[]) {
  let state = stateOf(product.data);
  const movements: KardexMovement[] = [];
  const steps: Step[] = [];
  const info = { id: product.id, nombre: product.data?.nombre, codigo: product.data?.codigo_principal };
  for (const op of ops) {
    let step: Step;
    if (isEntry(op.tipo)) {
      step = entryAt(state, op.cantidad, op.costo ?? averageCost(state), op.total);
    } else if (op.costo !== undefined) {
      step = exitAt(state, op.cantidad, op.costo, op.total);
    } else {
      step = exitAtAverage(state, op.cantidad);
    }
    state = step.state;
    steps.push(step);
    movements.push(buildMovement(info, op.tipo, step, op));
  }
  return { fields: productFields(state), movements, steps, state };
}

/** Costo guardado por producto en un documento de venta: { [productoId]: { cantidad, total } }. */
export type DocCost = Record<string, { cantidad: number; total: number }>;

export function addDocCost(acc: DocCost, productoId: string, step: Step) {
  const prev = acc[productoId] ?? { cantidad: 0, total: 0 };
  acc[productoId] = { cantidad: Math.round((prev.cantidad + step.cantidad) * 1e6) / 1e6, total: r2(prev.total + step.total) };
  return acc;
}

export const docCostTotal = (c: DocCost | undefined | null) => r2(Object.values(c ?? {}).reduce((s, x) => s + (Number(x?.total) || 0), 0));

/** Costo de devolver `cantidad` de lo que salió en un documento (proporcional; lo último se lleva el resto exacto). */
export function returnCost(salio: { cantidad: number; total: number } | undefined, yaDevuelto: { cantidad: number; total: number } | undefined, cantidad: number) {
  if (!salio || !(salio.cantidad > 0)) return null;
  const devuelto = yaDevuelto ?? { cantidad: 0, total: 0 };
  const pendiente = Math.round((salio.cantidad - devuelto.cantidad) * 1e6) / 1e6;
  const q = Math.min(cantidad, Math.max(pendiente, 0));
  if (!(q > 0)) return null;
  const costo = r4(salio.total / salio.cantidad);
  const total = q === pendiente ? r2(salio.total - devuelto.total) : r2(q * costo);
  return { cantidad: q, costo, total };
}
