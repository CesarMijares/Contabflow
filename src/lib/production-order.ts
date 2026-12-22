import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { HttpError } from '@/lib/http-error';
import { addDocCost, docCostTotal, exitAtAverage, r4, stateOf, type DocCost, type MoveOp } from '@/lib/kardex';
import { applyMovesInTx, ensureKardexAccounts, inventoryLegs, readKardexConfigInTx, type ResolvedAccount } from '@/lib/kardex-admin';
import { toInventoryQuantity } from '@/lib/production-units';
import { accountType, isServiceProduct, loadAccounts, normalizeText } from '@/lib/sales-accounts';

export type ProductionOrderInput = {
  companyId: string;
  uid: string;
  userEmail: string;
  orderNumber: string;
  productionDate: string;
  finishedProductId: string;
  quantityProduced: number;
  productionUnit: string;
  ingredients: Array<{ productId: string; productName: string; quantity: number; unit: string }>;
  batchNumber: string;
  shift: string;
  formula: string;
  notes: string;
};

/**
 * Orden de producción (H-27), en una sola transacción:
 * 1. Los materiales salen del inventario a su costo promedio (nunca al precio de venta).
 * 2. El producto terminado entra con la suma de esos costos.
 * 3. Asiento: Debe Inventario de productos terminados, Haber la cuenta de inventario de los materiales.
 */
export async function registerProductionOrder(input: ProductionOrderInput) {
  const { companyId, uid, orderNumber, productionDate: fecha } = input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new HttpError('La fecha de producción no es válida.', 400);
  if (fecha > hoyEcuador()) throw new HttpError('La fecha de producción no puede ser futura.', 400);
  if (input.ingredients.some((i) => i.productId === input.finishedProductId)) {
    throw new HttpError('El producto terminado no puede ser también un material.', 400);
  }

  const companyRef = adminDb.collection('companies').doc(companyId);
  const { inventario } = await ensureKardexAccounts(companyId, uid, ['inventario']);
  const terminados = (await loadAccounts(companyId)).find((a) => accountType(a) === 'ASSET' && /productos? terminad/.test(normalizeText(String(a.name ?? ''))));
  const cuentaTerminados: ResolvedAccount = terminados
    ? { id: terminados.id, code: String(terminados.code ?? terminados.id), name: String(terminados.name ?? '') }
    : inventario;

  const orderRef = companyRef.collection('production_orders').doc();
  const entryRef = companyRef.collection('journal_entries').doc();
  const materialIds = [...new Set(input.ingredients.map((i) => i.productId))];

  return adminDb.runTransaction(async (tx) => {
    const kardex = await readKardexConfigInTx(tx, companyRef);
    const [periodo, terminado, ...materiales] = await Promise.all([
      tx.get(companyRef.collection('closed_periods').doc(fecha.slice(0, 7))),
      tx.get(companyRef.collection('productos').doc(input.finishedProductId)),
      ...materialIds.map((id) => tx.get(companyRef.collection('productos').doc(id))),
    ]);
    if (periodo.exists) throw new HttpError(`El período ${fecha.slice(0, 7)} está cerrado. Reábrelo para registrar la orden.`, 400);
    if (!terminado.exists) throw new HttpError('El producto terminado no existe.', 404);
    const nombreTerminado = String(terminado.data()?.nombre ?? '').trim();
    const producida = toInventoryQuantity(input.quantityProduced, input.productionUnit, terminado.data()?.unidad_medida);
    if (producida === null || !(producida > 0)) throw new HttpError(`La unidad de producción no es compatible con la de ${nombreTerminado}.`, 400);
    if (isServiceProduct(terminado.data())) throw new HttpError('Un servicio no se produce: elige un producto del inventario.', 400);

    const costo: DocCost = {};
    const lineas = materiales.flatMap((snap, i) => {
      const nombre = String(snap.data()?.nombre ?? '') || input.ingredients.find((x) => x.productId === materialIds[i])?.productName || materialIds[i];
      if (!snap.exists) throw new HttpError(`El material ${nombre} no existe.`, 404);
      if (isServiceProduct(snap.data())) throw new HttpError(`${nombre} es un servicio y no se puede consumir del inventario.`, 400);
      let state = stateOf(snap.data());
      const pedidos = input.ingredients.filter((x) => x.productId === snap.id);
      const cantidades = pedidos.map((x) => {
        const q = toInventoryQuantity(x.quantity, x.unit, snap.data()?.unidad_medida);
        if (q === null || !(q > 0)) throw new HttpError(`La unidad de consumo de ${nombre} no es compatible con la del inventario.`, 400);
        return q;
      });
      const total = Math.round(cantidades.reduce((s, q) => s + q, 0) * 1e6) / 1e6;
      if (total > state.cantidad) throw new HttpError(`No alcanza ${nombre}: necesitas ${total} y hay ${state.cantidad}.`, 400);
      return pedidos.map((x, j) => {
        const step = exitAtAverage(state, cantidades[j]);
        if (!(step.total > 0)) throw new HttpError(`${nombre} no tiene costo en el inventario. Registra su compra o su saldo inicial.`, 400);
        state = step.state;
        addDocCost(costo, snap.id, step);
        return {
          productId: snap.id,
          productCode: String(snap.data()?.codigo_principal ?? ''),
          productName: nombre,
          inventoryUnit: String(snap.data()?.unidad_medida || 'unidad'),
          quantity: x.quantity,
          unit: x.unit,
          inventoryQuantity: step.cantidad,
          unitCost: r4(step.total / x.quantity),
          subtotal: step.total,
        };
      });
    });
    const totalCost = docCostTotal(costo);
    // Lectura antes de escribir: un material puede ser, a su vez, un producto terminado con cuenta propia.
    const haberes = await inventoryLegs(companyId, costo, inventario);

    const documento = `Orden ${orderNumber}`;
    const now = FieldValue.serverTimestamp();
    const mover = (snap: FirebaseFirestore.DocumentSnapshot, ops: Array<Pick<MoveOp, 'tipo' | 'cantidad' | 'costo' | 'total' | 'detalle'>>, extra: Record<string, unknown> = {}) => {
      if (kardex.activo) {
        applyMovesInTx(tx, snap, ops.map((op) => ({ ...op, fecha, documento, origen: { module: 'produccion', id: orderRef.id } })), uid, { ...extra, updatedAt: now });
        return;
      }
      // Sin Kardex solo se lleva la existencia, como en las ventas; lo producido guarda además su costo.
      const neto = ops.reduce((s, op) => s + (op.tipo === 'produccion_ingreso' ? op.cantidad : -op.cantidad), 0);
      tx.update(snap.ref, {
        ...extra,
        cantidad: Math.round(((Number(snap.data()?.cantidad) || 0) + neto) * 1e6) / 1e6,
        updated_at: new Date().toISOString(),
        updatedAt: now,
      });
    };
    for (const snap of materiales) {
      mover(snap, lineas.filter((l) => l.productId === snap.id).map((l) => ({ tipo: 'produccion_consumo' as const, cantidad: l.inventoryQuantity, detalle: nombreTerminado })));
    }
    const unitario = r4(totalCost / producida);
    mover(
      terminado,
      [{ tipo: 'produccion_ingreso', cantidad: producida, costo: unitario, total: totalCost, detalle: input.batchNumber ? `Lote ${input.batchNumber}` : '' }],
      {
        ...(cuentaTerminados.id !== inventario.id ? { cuentaInventarioId: cuentaTerminados.id } : {}),
        ...(kardex.activo ? {} : { precio_compra_unitario: unitario }),
      }
    );

    // Si todo está en la misma cuenta de inventario, el valor no cambia de cuenta y no hace falta asiento.
    const conAsiento = haberes.some((h) => h.account.id !== cuentaTerminados.id);
    const linkedJournalEntryId = conAsiento ? entryRef.id : null;
    const accountingMessage = conAsiento
      ? `Se generó el asiento contable ${entryRef.id}.`
      : 'Los materiales y el producto terminado usan la misma cuenta de inventario: no hace falta asiento.';
    if (conAsiento) {
      const reference = { module: 'produccion', operationId: orderRef.id, orderNumber };
      const lines = [
        { account: cuentaTerminados, debe: totalCost, haber: 0 },
        ...haberes.map((h) => ({ account: h.account, debe: 0, haber: h.amount })),
      ];
      tx.set(entryRef, {
        companyId,
        date: fecha,
        description: `Producción ${orderNumber} de ${nombreTerminado}`,
        status: 'POSTED',
        reference,
        ref: reference,
        totals: { debe: totalCost, haber: totalCost },
        lineCount: lines.length,
        isBalanced: true,
        validationErrors: [],
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
      });
      for (const l of lines) {
        tx.set(companyRef.collection('journal_lines').doc(), {
          entryId: entryRef.id,
          accountId: l.account.id,
          accountCode: l.account.code,
          accountName: l.account.name,
          debe: l.debe,
          haber: l.haber,
          detalle: `Producción ${orderNumber}`,
          createdAt: now,
        });
      }
    }

    const status = 'Contabilizada';
    tx.set(orderRef, {
      companyId,
      orderNumber,
      productionDate: fecha,
      finishedProductId: terminado.id,
      finishedProductName: `${String(terminado.data()?.codigo_principal ?? '').trim()} - ${nombreTerminado}`,
      quantityProduced: input.quantityProduced,
      productionUnit: input.productionUnit,
      totalCost,
      unitCost: r4(totalCost / input.quantityProduced),
      batchNumber: input.batchNumber,
      shift: input.shift,
      formula: input.formula,
      notes: input.notes,
      ingredients: lineas,
      status,
      accountingMessage,
      linkedJournalEntryId,
      movedInventory: true,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
    });
    tx.set(companyRef.collection('auditoria').doc(), {
      companyId,
      userId: uid,
      userName: input.userEmail || 'Usuario',
      userEmail: input.userEmail,
      userAvatar: '',
      action: 'CREAR',
      module: 'Produccion',
      description: `Registró la orden ${orderNumber} para ${nombreTerminado} por ${totalCost.toFixed(2)}.`,
      createdAt: now,
      updatedAt: now,
    });
    return { orderId: orderRef.id, status, accountingMessage, linkedJournalEntryId, totalCost };
  });
}
