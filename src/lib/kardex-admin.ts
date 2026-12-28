import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { normalizeText } from '@/lib/sales-accounts';
import { getByIds, whereIn } from '@/lib/firestore-batches';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import {
  ADJUSTMENT_REASONS,
  docCostTotal,
  planMoves,
  r2,
  r4,
  reconciliation,
  suggestedInitialCost,
  valuationRow,
  type DocCost,
  type KardexMovement,
  type MoveOp,
} from '@/lib/kardex';

/**
 * Kardex (ítem 59). Estado en el producto (cantidad, kardex_valor, costo_promedio) y movimientos en
 * companies/{c}/kardex_movimientos (con productoId y orden; entran en el respaldo y sobreviven al
 * borrado del producto). Se activa por empresa en companies/{c}/config/kardex.
 * Mientras no está activo, el inventario funciona como antes (sin costo de ventas).
 */

export class KardexError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type KardexConfig = { activo: boolean; fechaCorte: string | null; activadoAt?: string | null; cuentaInventarioId?: string | null; permitirStockNegativo?: boolean };

const company = (companyId: string) => adminDb.collection('companies').doc(companyId);
export const kardexConfigRef = (companyRef: DocumentReference) => companyRef.collection('config').doc('kardex');

function parseConfig(data: Record<string, any> | undefined): KardexConfig {
  return {
    activo: data?.activo === true,
    fechaCorte: data?.fechaCorte ?? null,
    activadoAt: data?.activadoAt ?? null,
    cuentaInventarioId: typeof data?.cuentaInventarioId === 'string' && data.cuentaInventarioId ? data.cuentaInventarioId : null,
    permitirStockNegativo: data?.permitirStockNegativo === true,
  };
}

export async function loadKardexConfig(companyId: string): Promise<KardexConfig> {
  return parseConfig((await kardexConfigRef(company(companyId)).get()).data());
}

/** Dentro de una transacción, ANTES de cualquier escritura. */
export async function readKardexConfigInTx(tx: Transaction, companyRef: DocumentReference): Promise<KardexConfig> {
  return parseConfig((await tx.get(kardexConfigRef(companyRef))).data());
}

let seq = 0;
const nextOrden = () => Date.now() * 1000 + (seq = (seq + 1) % 1000);

/** Escribe los movimientos de un producto (en orden). */
export function writeMovementsInTx(tx: Transaction, productRef: DocumentReference, movements: KardexMovement[], uid: string) {
  // productRef = companies/{companyId}/productos/{id}
  const companyRef = company(productRef.path.split('/')[1]);
  for (const m of movements) {
    tx.set(companyRef.collection('kardex_movimientos').doc(), {
      ...m,
      orden: nextOrden(),
      registradoAt: FieldValue.serverTimestamp(),
      createdBy: uid || 'sistema',
    });
  }
}

/** Aplica movimientos a un producto ya leído en la transacción: actualiza el producto y escribe el Kardex. */
export function applyMovesInTx(
  tx: Transaction,
  snap: FirebaseFirestore.DocumentSnapshot,
  ops: MoveOp[],
  uid: string,
  extra: Record<string, unknown> = {}
) {
  const plan = planMoves({ id: snap.id, data: snap.data() }, ops);
  if (snap.exists) tx.update(snap.ref, { ...plan.fields, ...extra, updated_at: new Date().toISOString() });
  writeMovementsInTx(tx, snap.ref, plan.movements, uid);
  return plan;
}

// ---------------------------------------------------------------------------------------------
// Cuentas

type AccountDef = { key: KardexAccountKey; id: string; code: string; name: string; type: string; match: (n: string) => boolean };
export type KardexAccountKey = 'inventario' | 'costoVentas' | 'merma' | 'consumo' | 'sobrante';
export type ResolvedAccount = { id: string; code: string; name: string };

const KARDEX_ACCOUNTS: AccountDef[] = [
  // Misma regla que Compras para encontrar la cuenta de inventario.
  { key: 'inventario', id: 'kardex_inventario', code: '1300', name: 'Inventario de mercaderías', type: 'ASSET', match: (n) => n.includes('inventario') || n.includes('mercaderia') },
  { key: 'costoVentas', id: 'kardex_costo_ventas', code: '5100', name: 'Costo de ventas', type: 'EXPENSE', match: (n) => n.includes('costo de venta') },
  { key: 'merma', id: 'kardex_merma', code: '5310', name: 'Pérdida por merma de inventario', type: 'EXPENSE', match: (n) => n.includes('merma') },
  { key: 'consumo', id: 'kardex_consumo', code: '5320', name: 'Consumo interno de inventario', type: 'EXPENSE', match: (n) => n.includes('consumo interno') },
  { key: 'sobrante', id: 'kardex_sobrante', code: '4310', name: 'Sobrante de inventario', type: 'INCOME', match: (n) => n.includes('sobrante') },
];

const free = (taken: Set<string>, code: string) => {
  let n = Number(code);
  while (taken.has(String(n))) n += 1;
  return String(n);
};

/** Cuentas que ya tiene la empresa, sin crear nada (para consultas). */
export async function findKardexAccounts(companyId: string, keys: KardexAccountKey[]): Promise<Partial<Record<KardexAccountKey, ResolvedAccount>>> {
  return resolveAccounts(companyId, 'sistema', keys, false);
}

/** Usa las cuentas que ya tenga la empresa y crea las que falten con un código libre. */
export async function ensureKardexAccounts(companyId: string, uid: string, keys: KardexAccountKey[]): Promise<Record<KardexAccountKey, ResolvedAccount>> {
  return resolveAccounts(companyId, uid, keys, true) as Promise<Record<KardexAccountKey, ResolvedAccount>>;
}

/** Cuentas de activo que pueden ser la de inventario (las que el Kardex y Compras aceptan). */
export function inventoryCandidates(accounts: any[]) {
  return accounts.filter((a) => (!a.type || a.type === 'ASSET') && KARDEX_ACCOUNTS[0].match(normalizeText(String(a.name ?? ''))));
}

/**
 * Cuenta de inventario de la empresa (H-09). 1) La elegida en la configuración del Kardex. 2) Si hay
 * varias candidatas, la que tiene saldo deudor más alto (donde está el inventario de verdad: en una
 * panadería, «Inventario de materia prima» y no «de mercaderías»). 3) Si no, la primera candidata.
 */
async function chosenInventoryAccount(companyId: string, accounts: any[]) {
  const cfg = (await kardexConfigRef(company(companyId)).get()).data();
  const elegida = typeof cfg?.cuentaInventarioId === 'string' ? accounts.find((a) => a.id === cfg.cuentaInventarioId) : null;
  if (elegida) return elegida;
  const candidatas = inventoryCandidates(accounts);
  if (candidatas.length <= 1) return candidatas[0] ?? null;
  const saldos = await Promise.all(
    candidatas.map(async (a) => ({ a, saldo: (await accountBalance(companyId, { id: a.id, code: String(a.code ?? a.id), name: String(a.name ?? '') }, null)).saldo }))
  );
  const mejor = saldos.reduce((m, x) => (x.saldo > m.saldo ? x : m), saldos[0]);
  const cuenta = mejor.saldo > 0 ? mejor.a : candidatas[0];
  // Con el Kardex activo, la elección queda fija para que no cambie cuando se muevan los saldos.
  if (cfg?.activo === true) await kardexConfigRef(company(companyId)).set({ cuentaInventarioId: cuenta.id }, { merge: true });
  return cuenta;
}

/** Cambia la cuenta de inventario que usan el Kardex y Compras (solo una que sea candidata). */
export async function setInventoryAccount(companyId: string, uid: string, accountId: string) {
  const ref = company(companyId);
  const snap = await ref.collection('chart_of_accounts').get();
  const accounts = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).filter((a) => a.isActive !== false && a.acceptsEntries !== false);
  const cuenta = inventoryCandidates(accounts).find((a) => a.id === accountId);
  if (!cuenta) throw new KardexError('Elige una cuenta de activo de inventario que acepte movimientos.');
  await kardexConfigRef(ref).set({ cuentaInventarioId: cuenta.id, cuentaInventarioCambiadaAt: new Date().toISOString(), cuentaInventarioCambiadaPor: uid }, { merge: true });
  await createAuditRecordAdmin({
    companyId,
    uid,
    action: 'CONFIGURAR',
    module: 'Inventario',
    description: `Cuenta de inventario del Kardex y Compras: ${String(cuenta.code ?? cuenta.id)} ${String(cuenta.name ?? '')}.`,
  });
  return { id: cuenta.id, code: String(cuenta.code ?? cuenta.id), name: String(cuenta.name ?? '') };
}

async function resolveAccounts(companyId: string, uid: string, keys: KardexAccountKey[], create: boolean): Promise<Partial<Record<KardexAccountKey, ResolvedAccount>>> {
  const ref = company(companyId).collection('chart_of_accounts');
  const snap = await ref.get();
  const accounts = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as any) }))
    .filter((a) => a.isActive !== false && a.acceptsEntries !== false);
  accounts.sort((a, b) => String(a.code ?? a.id).localeCompare(String(b.code ?? b.id), 'es', { numeric: true }));
  const codes = new Set(snap.docs.map((d) => String(d.data().code ?? '')));
  const out: Partial<Record<KardexAccountKey, ResolvedAccount>> = {};
  for (const def of KARDEX_ACCOUNTS) {
    if (!keys.includes(def.key)) continue;
    const found =
      (def.key === 'inventario' ? await chosenInventoryAccount(companyId, accounts) : null) ??
      accounts.find((a) => a.systemKey === def.id) ??
      accounts.find((a) => (!a.type || a.type === def.type) && def.match(normalizeText(String(a.name ?? ''))));
    if (found) {
      out[def.key] = { id: found.id, code: String(found.code ?? found.id), name: String(found.name ?? def.name) };
      continue;
    }
    if (!create) continue;
    const code = free(codes, def.code);
    codes.add(code);
    await ref.doc(def.id).set(
      {
        code,
        name: def.name,
        type: def.type,
        nature: def.type === 'INCOME' ? 'CREDIT' : 'DEBIT',
        financialGroup: def.type === 'EXPENSE' ? 'EXPENSE' : def.type === 'INCOME' ? 'INCOME' : 'CURRENT_ASSET',
        parentId: null,
        balance: 0,
        isActive: true,
        acceptsEntries: true,
        systemKey: def.id,
        companyId,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: uid || 'sistema',
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    out[def.key] = { id: def.id, code, name: def.name };
  }
  return out;
}

const line = (a: ResolvedAccount, debe: number, haber: number, detalle: string) => ({
  accountId: a.id,
  accountCode: a.code,
  accountName: a.name,
  debe: r2(debe),
  haber: r2(haber),
  detalle,
});

/** Parte de un asiento que va a cada cuenta de inventario. */
export type InventoryLeg = { account: ResolvedAccount; amount: number };

/**
 * Reparte el costo por la cuenta de inventario de cada producto (H-27): lo que se fabrica se guarda en
 * «Inventario de productos terminados» y lo demás en la cuenta de inventario de la empresa.
 */
export async function inventoryLegs(companyId: string, costo: DocCost, main: ResolvedAccount): Promise<InventoryLeg[]> {
  const ids = Object.keys(costo);
  const propias = await productInventoryAccounts(companyId, await getByIds(company(companyId).collection('productos'), ids));
  const legs = new Map<string, InventoryLeg>();
  for (const id of ids) {
    const account = propias.get(id) ?? main;
    const leg = legs.get(account.id) ?? { account, amount: 0 };
    leg.amount = r2(leg.amount + (Number(costo[id]?.total) || 0));
    legs.set(account.id, leg);
  }
  return [...legs.values()].filter((l) => l.amount > 0);
}

/** Cuenta de inventario propia de cada producto que la tenga (y siga activa). */
export async function productInventoryAccounts(companyId: string, productos: Array<{ id: string; data: () => any }>) {
  const porProducto = productos
    .map((d) => [d.id, String(d.data()?.cuentaInventarioId ?? '')] as const)
    .filter(([, cuenta]) => cuenta);
  const cuentas = new Map(
    (await getByIds(company(companyId).collection('chart_of_accounts'), [...new Set(porProducto.map(([, c]) => c))]))
      .filter((d) => d.exists && d.data()?.isActive !== false && d.data()?.acceptsEntries !== false)
      .map((d) => [d.id, { id: d.id, code: String(d.data()?.code ?? d.id), name: String(d.data()?.name ?? '') } as ResolvedAccount])
  );
  return new Map(porProducto.flatMap(([id, c]) => (cuentas.has(c) ? [[id, cuentas.get(c)!] as const] : [])));
}

/** Asiento con id fijo (idempotente: si ya existe, no se repite). */
async function postTwoLineEntry(input: {
  companyId: string;
  entryId: string;
  date: string;
  description: string;
  debit: ResolvedAccount | InventoryLeg[];
  credit: ResolvedAccount | InventoryLeg[];
  amount: number;
  module: string;
  operationId: string;
  uid: string;
  validate?: boolean;
}) {
  const ref = company(input.companyId).collection('journal_entries').doc(input.entryId);
  if ((await ref.get()).exists) return input.entryId;
  const legs = (x: ResolvedAccount | InventoryLeg[]) => (Array.isArray(x) ? x : [{ account: x, amount: input.amount }]);
  const lines = [
    ...legs(input.debit).map((l) => line(l.account, l.amount, 0, input.description)),
    ...legs(input.credit).map((l) => line(l.account, 0, l.amount, input.description)),
  ];
  if (input.validate) await validateFiscalRules(input.companyId, input.date, lines);
  await writePostedEntry(
    { companyId: input.companyId, date: input.date, description: input.description, reference: { module: input.module, operationId: input.operationId }, lines } as any,
    input.uid || 'sistema',
    input.entryId
  );
  await ref.set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
  return input.entryId;
}

/**
 * Costo de ventas de un documento ya autorizado (factura o nota de venta POS): Debe Costo de ventas,
 * Haber Inventario por lo que guardó en kardexCosto. Idempotente. Nunca lanza: si falla, lo anota.
 */
export async function postSaleCostSafely(companyId: string, docId: string) {
  const ref = company(companyId).collection('facturas').doc(docId);
  try {
    const doc = (await ref.get()).data();
    if (!doc || doc.costoVentaEntryId) return doc?.costoVentaEntryId ?? null;
    const total = docCostTotal(doc.kardexCosto as DocCost);
    if (!(total > 0)) return null;
    const acc = await ensureKardexAccounts(companyId, 'sistema', ['inventario', 'costoVentas']);
    const numero = String(doc.numero || docId);
    const pos = doc.tipo === 'POS' || doc.origen === 'pos';
    const entryId = await postTwoLineEntry({
      companyId,
      entryId: `kardex-costo-${docId}`,
      date: String(doc.fechaEmision || doc.fecha || hoyEcuador()).slice(0, 10),
      description: `Costo de ventas ${pos ? 'nota de venta POS' : 'factura'} ${numero}`,
      debit: acc.costoVentas,
      credit: await inventoryLegs(companyId, doc.kardexCosto as DocCost, acc.inventario),
      amount: total,
      module: 'kardex',
      operationId: `facturas/${docId}`,
      uid: 'sistema',
    });
    await ref.set({ costoVentaEntryId: entryId, costoVenta: total, costoVentaError: FieldValue.delete() }, { merge: true });
    return entryId;
  } catch (error) {
    console.error('No se pudo registrar el costo de ventas:', (error as Error).message);
    await ref.set({ costoVentaError: (error as Error).message.slice(0, 300) }, { merge: true }).catch(() => undefined);
    return null;
  }
}

/** Devolución por nota de crédito: Debe Inventario, Haber Costo de ventas al costo con que salió. Nunca lanza. */
export async function postReturnCostSafely(companyId: string, notaId: string) {
  const ref = company(companyId).collection('notasCredito').doc(notaId);
  try {
    const nota = (await ref.get()).data();
    if (!nota || nota.costoDevolucionEntryId) return nota?.costoDevolucionEntryId ?? null;
    const total = docCostTotal(nota.kardexCosto as DocCost);
    if (!(total > 0)) return null;
    const acc = await ensureKardexAccounts(companyId, 'sistema', ['inventario', 'costoVentas']);
    const entryId = await postTwoLineEntry({
      companyId,
      entryId: `kardex-devolucion-${notaId}`,
      date: String(nota.fechaEmision || hoyEcuador()).slice(0, 10),
      description: `Devolución al inventario, nota de crédito ${nota.numero || notaId}`,
      debit: await inventoryLegs(companyId, nota.kardexCosto as DocCost, acc.inventario),
      credit: acc.costoVentas,
      amount: total,
      module: 'kardex',
      operationId: `notasCredito/${notaId}`,
      uid: 'sistema',
    });
    await ref.set({ costoDevolucionEntryId: entryId, costoDevolucion: total, costoDevolucionError: FieldValue.delete() }, { merge: true });
    return entryId;
  } catch (error) {
    console.error('No se pudo registrar el costo de la devolución:', (error as Error).message);
    await ref.set({ costoDevolucionError: (error as Error).message.slice(0, 300) }, { merge: true }).catch(() => undefined);
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Consultas

export async function listMovements(companyId: string, productoId: string, desde?: string, hasta?: string) {
  const productRef = company(companyId).collection('productos').doc(productoId);
  const productSnap = await productRef.get();
  if (!productSnap.exists) throw new KardexError('Producto no encontrado.', 404);
  // Igualdad sola (sin índice compuesto); el orden se aplica aquí.
  const snap = await company(companyId).collection('kardex_movimientos').where('productoId', '==', productoId).limit(20000).get();
  const all = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as KardexMovement & { orden: number }) }))
    .sort((a, b) => a.orden - b.orden);
  const enRango = all.filter((m) => (!desde || m.fecha >= desde) && (!hasta || m.fecha <= hasta));
  const anteriores = desde ? all.filter((m) => m.fecha < desde) : [];
  const previo = anteriores.length ? anteriores[anteriores.length - 1].saldo : null;
  const ventas = enRango.reduce((s, m) => {
    if (m.tipo === 'venta' || m.tipo === 'pos') return s + (m.salida?.total ?? 0);
    if (m.tipo === 'devolucion_venta' || m.tipo === 'venta_liberada') return s - (m.entrada?.total ?? 0);
    return s;
  }, 0);
  const p = productSnap.data() ?? {};
  return {
    producto: valuationRow(productSnap.id, p),
    unidad: String(p.unidad_medida || 'unidad'),
    saldoAnterior: previo,
    costoVentas: r2(ventas),
    movimientos: enRango.map(({ orden: _orden, ...m }) => {
      void _orden;
      return m;
    }),
  };
}

/** Saldo contable (solo asientos contabilizados) de una cuenta y los asientos que no vienen del Kardex. */
async function accountBalance(companyId: string, account: ResolvedAccount, desde: string | null) {
  const ref = company(companyId);
  const linesCol = ref.collection('journal_lines');
  const [byId, byCode] = await Promise.all([whereIn(linesCol, 'accountId', [account.id]), whereIn(linesCol, 'accountCode', [account.code])]);
  const lines = [...new Map([...byId, ...byCode].map((d) => [d.id, d])).values()];
  const entries = await getByIds(ref.collection('journal_entries'), [...new Set(lines.map((d) => String(d.data().entryId || '')))]);
  const entryMap = new Map(entries.filter((e) => e.exists).map((e) => [e.id, e.data() ?? {}]));
  let saldo = 0;
  const externos = new Map<string, { id: string; fecha: string; descripcion: string; importe: number }>();
  const PROPIOS = new Set(['kardex', 'purchases', 'purchase_void', 'produccion']);
  for (const d of lines) {
    const l = d.data();
    const e = entryMap.get(String(l.entryId));
    if (!e || String(e.status || 'POSTED') !== 'POSTED') continue;
    const importe = (Number(l.debe) || 0) - (Number(l.haber) || 0);
    saldo += importe;
    const modulo = String(e.reference?.module ?? e.ref?.module ?? '');
    if (desde && String(e.date) >= desde && !PROPIOS.has(modulo)) {
      const x = externos.get(String(l.entryId)) ?? { id: String(l.entryId), fecha: String(e.date), descripcion: String(e.description ?? ''), importe: 0 };
      x.importe = r2(x.importe + importe);
      externos.set(x.id, x);
    }
  }
  return { saldo: r2(saldo), externos: [...externos.values()].filter((x) => Math.abs(x.importe) >= 0.01) };
}

export async function loadValuation(companyId: string) {
  const ref = company(companyId);
  const [config, productos, acc] = await Promise.all([
    loadKardexConfig(companyId),
    ref.collection('productos').limit(5000).get(),
    findKardexAccounts(companyId, ['inventario']),
  ]);
  const filas = productos.docs.map((d) => valuationRow(d.id, d.data())).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const total = r2(filas.reduce((s, f) => s + f.valor, 0));
  // El inventario contable es la cuenta de la empresa más las propias de los productos fabricados.
  const cuentas = new Map([...(await productInventoryAccounts(companyId, productos.docs)).values()].map((a) => [a.id, a]));
  if (acc.inventario) cuentas.set(acc.inventario.id, acc.inventario);
  const saldos = await Promise.all([...cuentas.values()].map((a) => accountBalance(companyId, a, config.fechaCorte)));
  const contable = { saldo: r2(saldos.reduce((s, x) => s + x.saldo, 0)), externos: saldos.flatMap((x) => x.externos) };
  const plan = (await ref.collection('chart_of_accounts').get()).docs
    .map((d) => ({ id: d.id, ...(d.data() as any) }))
    .filter((a) => a.isActive !== false && a.acceptsEntries !== false);
  return {
    config,
    cuenta: acc.inventario ?? null,
    cuentasInventario: inventoryCandidates(plan).map((a) => ({ id: a.id, code: String(a.code ?? a.id), name: String(a.name ?? '') })),
    filas,
    cuadre: reconciliation(total, contable.saldo),
    asientosExternos: contable.externos,
    conteos: {
      conExistencia: filas.filter((f) => f.cantidad > 0).length,
      bajoMinimo: filas.filter((f) => f.estado === 'bajo_minimo').length,
      agotados: filas.filter((f) => f.estado === 'agotado').length,
      negativos: filas.filter((f) => f.estado === 'negativo').length,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Activación

export async function previewActivation(companyId: string) {
  const ref = company(companyId);
  const [config, productos, acc] = await Promise.all([
    loadKardexConfig(companyId),
    ref.collection('productos').limit(5000).get(),
    findKardexAccounts(companyId, ['inventario']),
  ]);
  const filas = productos.docs
    .map((d) => {
      const p = d.data();
      const s = suggestedInitialCost(p);
      return { productoId: d.id, codigo: String(p.codigo_principal ?? ''), nombre: String(p.nombre ?? ''), cantidad: Number(p.cantidad) || 0, costo: s.costo, origen: s.origen };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const contable = acc.inventario ? await accountBalance(companyId, acc.inventario, null) : { saldo: 0 };
  return { config, hoy: hoyEcuador(), cuenta: acc.inventario ?? null, filas, inventarioContable: contable.saldo };
}

/**
 * Activa el Kardex con saldo inicial = existencia actual × costo (sugerido o escrito). Fecha de corte: hoy.
 * Si ajustarDiferencia, registra Costo de ventas contra Inventario por la diferencia con la cuenta.
 */
export async function activateKardex(companyId: string, uid: string, input: { costos: Record<string, number>; ajustarDiferencia: boolean }) {
  const ref = company(companyId);
  const hoy = hoyEcuador();
  const preview = await previewActivation(companyId);
  if (preview.config.activo) throw new KardexError('El Kardex ya está activo en esta empresa.', 409);

  const conStock = preview.filas.filter((f) => f.cantidad !== 0);
  const negativos = conStock.filter((f) => f.cantidad < 0);
  if (negativos.length) {
    throw new KardexError(`Corrige primero el stock negativo de ${negativos.slice(0, 3).map((f) => f.nombre).join(', ')}${negativos.length > 3 ? '…' : ''}: el saldo inicial no puede ser negativo.`);
  }
  const costoDe = (f: (typeof conStock)[number]) => {
    const escrito = Number(input.costos?.[f.productoId]);
    return Number.isFinite(escrito) && escrito > 0 ? r4(escrito) : f.costo;
  };
  const sinCosto = conStock.filter((f) => !(Number(costoDe(f)) > 0));
  if (sinCosto.length) {
    throw new KardexError(`Falta el costo inicial de ${sinCosto.length} producto(s): ${sinCosto.slice(0, 3).map((f) => f.nombre).join(', ')}${sinCosto.length > 3 ? '…' : ''}.`);
  }

  const totalKardex = r2(conStock.reduce((s, f) => s + r2(f.cantidad * costoDe(f)!), 0));
  const diferencia = r2(preview.inventarioContable - totalKardex);
  if (input.ajustarDiferencia && Math.abs(diferencia) >= 0.01) {
    await validateFiscalRules(companyId, hoy, []);
  }

  // Saldo inicial por producto, en lotes (cada producto: su estado y su movimiento).
  const origen = { module: 'kardex', id: 'activacion' };
  for (let i = 0; i < conStock.length; i += 200) {
    const lote = conStock.slice(i, i + 200);
    await adminDb.runTransaction(async (tx) => {
      const cfg = await readKardexConfigInTx(tx, ref);
      if (cfg.activo) throw new KardexError('El Kardex ya está activo en esta empresa.', 409);
      const snaps = await Promise.all(lote.map((f) => tx.get(ref.collection('productos').doc(f.productoId))));
      snaps.forEach((snap, k) => {
        if (!snap.exists) return;
        const f = lote[k];
        // Se parte de cero: el saldo inicial es la existencia actual (releída) al costo elegido.
        const cantidad = Number(snap.data()?.cantidad) || 0;
        if (cantidad <= 0) {
          tx.update(snap.ref, { kardex_valor: 0, costo_promedio: costoDe(f)!, updated_at: new Date().toISOString() });
          return;
        }
        const plan = planMoves({ id: snap.id, data: { ...snap.data(), cantidad: 0, kardex_valor: 0 } }, [
          { tipo: 'saldo_inicial', cantidad, costo: costoDe(f)!, fecha: hoy, documento: 'SALDO INICIAL', detalle: 'Activación del Kardex', origen },
        ]);
        tx.update(snap.ref, { ...plan.fields, updated_at: new Date().toISOString() });
        writeMovementsInTx(tx, snap.ref, plan.movements, uid);
      });
    });
  }
  // Productos sin existencia: costo promedio sugerido y valor cero.
  for (const f of preview.filas.filter((x) => x.cantidad === 0)) {
    await ref.collection('productos').doc(f.productoId).set({ kardex_valor: 0, costo_promedio: costoDe(f as any) ?? 0 }, { merge: true });
  }

  let ajusteEntryId: string | null = null;
  if (input.ajustarDiferencia && Math.abs(diferencia) >= 0.01) {
    const acc = await ensureKardexAccounts(companyId, uid, ['inventario', 'costoVentas']);
    ajusteEntryId = await postTwoLineEntry({
      companyId,
      entryId: `kardex-activacion-${companyId}`,
      date: hoy,
      description: 'Ajuste de inventario al activar el Kardex',
      debit: diferencia > 0 ? acc.costoVentas : acc.inventario,
      credit: diferencia > 0 ? acc.inventario : acc.costoVentas,
      amount: Math.abs(diferencia),
      module: 'kardex',
      operationId: 'activacion',
      uid,
    });
  }

  await kardexConfigRef(ref).set({
    activo: true,
    fechaCorte: hoy,
    metodo: 'promedio_ponderado',
    activadoAt: new Date().toISOString(),
    activadoPor: uid,
    saldoInicial: totalKardex,
    inventarioContable: preview.inventarioContable,
    diferencia,
    ajusteEntryId,
    // La cuenta con la que se comparó queda fija (H-09): Compras y el costo de ventas usan la misma.
    cuentaInventarioId: preview.cuenta?.id ?? null,
  });
  await createAuditRecordAdmin({
    companyId,
    uid,
    action: 'CONFIGURAR',
    module: 'Inventario',
    description: `Activó el Kardex (promedio ponderado) con saldo inicial de ${totalKardex.toFixed(2)} en ${conStock.length} productos${ajusteEntryId ? ` y ajuste de ${diferencia.toFixed(2)}` : ''}.`,
  });
  return { fechaCorte: hoy, saldoInicial: totalKardex, productos: conStock.length, diferencia, ajusteEntryId };
}

// ---------------------------------------------------------------------------------------------
// Ajustes

export type AdjustmentInput = {
  productoId: string;
  tipo: 'entrada' | 'salida';
  motivo: string;
  cantidad: number;
  costo?: number;
  fecha: string;
  detalle?: string;
  cuentaId?: string;
};

export async function registerAdjustment(companyId: string, uid: string, input: AdjustmentInput) {
  const ref = company(companyId);
  const config = await loadKardexConfig(companyId);
  if (!config.activo) throw new KardexError('Activa el Kardex antes de registrar ajustes de inventario.', 409);
  const motivos = ADJUSTMENT_REASONS[input.tipo] as readonly string[];
  if (!motivos?.includes(input.motivo)) throw new KardexError('Elige un motivo válido.');
  const cantidad = Number(input.cantidad);
  if (!(cantidad > 0) || cantidad > 1e9) throw new KardexError('La cantidad debe ser mayor que cero.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.fecha)) throw new KardexError('Fecha no válida.');
  if (input.fecha > hoyEcuador()) throw new KardexError('La fecha no puede ser futura.');
  if (input.fecha < String(config.fechaCorte)) throw new KardexError('La fecha no puede ser anterior a la activación del Kardex.');
  const detalle = String(input.detalle ?? '').trim().slice(0, 200);
  if (input.motivo === 'Otro' && !detalle) throw new KardexError('Escribe el detalle del ajuste.');

  const keys: KardexAccountKey[] = input.tipo === 'salida' ? ['inventario', 'merma', 'consumo'] : ['inventario', 'sobrante'];
  const acc = await ensureKardexAccounts(companyId, uid, keys);
  let contra: ResolvedAccount = input.tipo === 'salida' ? (input.motivo === 'Consumo interno' ? acc.consumo : acc.merma) : acc.sobrante;
  if (input.cuentaId) {
    const c = await ref.collection('chart_of_accounts').doc(input.cuentaId).get();
    const d = c.data();
    const tipoOk = input.tipo === 'salida' ? ['EXPENSE', 'COST'].includes(String(d?.type)) : ['INCOME'].includes(String(d?.type));
    if (!c.exists || d?.isActive === false || d?.acceptsEntries === false || !tipoOk) {
      throw new KardexError(input.tipo === 'salida' ? 'La contrapartida debe ser una cuenta de gasto que acepte movimientos.' : 'La contrapartida debe ser una cuenta de ingreso que acepte movimientos.');
    }
    contra = { id: c.id, code: String(d?.code ?? c.id), name: String(d?.name ?? '') };
  }
  await validateFiscalRules(companyId, input.fecha, []);

  const counterRef = kardexConfigRef(ref);
  const result = await adminDb.runTransaction(async (tx) => {
    const cfg = (await tx.get(counterRef)).data() ?? {};
    const snap = await tx.get(ref.collection('productos').doc(input.productoId));
    if (!snap.exists) throw new KardexError('Producto no encontrado.', 404);
    const n = (Number(cfg.ultimoAjuste) || 0) + 1;
    const numero = `AJ-${String(n).padStart(4, '0')}`;
    const costoEntrada = input.tipo === 'entrada' && Number(input.costo) > 0 ? r4(Number(input.costo)) : undefined;
    const plan = applyMovesInTx(
      tx,
      snap,
      [
        {
          tipo: input.tipo === 'salida' ? 'ajuste_salida' : 'ajuste_entrada',
          cantidad,
          ...(costoEntrada !== undefined ? { costo: costoEntrada } : {}),
          fecha: input.fecha,
          documento: `Ajuste ${numero}`,
          detalle: `${input.motivo}${detalle ? `: ${detalle}` : ''}`,
          origen: { module: 'kardex-ajuste', id: numero },
        },
      ],
      uid
    );
    tx.set(counterRef, { ultimoAjuste: n }, { merge: true });
    const ajusteRef = ref.collection('ajustes_inventario').doc(numero);
    tx.set(ajusteRef, {
      numero,
      productoId: snap.id,
      productoNombre: String(snap.data()?.nombre ?? ''),
      tipo: input.tipo,
      motivo: input.motivo,
      detalle,
      cantidad,
      costo: plan.steps[0].costo,
      total: plan.steps[0].total,
      fecha: input.fecha,
      cuenta: contra,
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { numero, step: plan.steps[0], productoId: snap.id, nombre: String(snap.data()?.nombre ?? ''), existencia: plan.state.cantidad };
  });

  let journalEntryId: string | null = null;
  if (result.step.total > 0) {
    const inventario = await inventoryLegs(companyId, { [result.productoId]: { cantidad: result.step.cantidad, total: result.step.total } }, acc.inventario);
    journalEntryId = await postTwoLineEntry({
      companyId,
      entryId: `kardex-ajuste-${result.numero}`,
      date: input.fecha,
      description: `Ajuste de inventario ${result.numero}: ${result.nombre} (${input.motivo})`,
      debit: input.tipo === 'salida' ? contra : inventario,
      credit: input.tipo === 'salida' ? inventario : contra,
      amount: result.step.total,
      module: 'kardex',
      operationId: `ajuste/${result.numero}`,
      uid,
    });
    await ref.collection('ajustes_inventario').doc(result.numero).set({ journalEntryId }, { merge: true });
  }
  await createAuditRecordAdmin({
    companyId,
    uid,
    action: 'create',
    module: 'Inventario',
    description: `Ajuste ${result.numero} (${input.tipo}) de ${cantidad} en ${result.nombre}: ${input.motivo}, ${result.step.total.toFixed(2)}.`,
  });
  return { numero: result.numero, total: result.step.total, costo: result.step.costo, existencia: result.existencia, journalEntryId };
}

export async function listAdjustments(companyId: string) {
  const snap = await company(companyId).collection('ajustes_inventario').orderBy('createdAt', 'desc').limit(20).get();
  return snap.docs.map((d) => {
    const a = d.data();
    return { numero: d.id, fecha: a.fecha, productoNombre: a.productoNombre, tipo: a.tipo, motivo: a.motivo, cantidad: a.cantidad, total: a.total, createdBy: a.createdBy };
  });
}
