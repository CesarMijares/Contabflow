import { loadCostCenters } from '@/lib/cost-centers-admin';
import { centerForPosting } from '@/lib/cost-centers';
import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { HttpError } from '@/lib/http-error';
import { invoiceBalanceCents } from '@/lib/invoice-status';
import { findSalesAccounts, isServiceProduct, serviceProductIds, splitSalesBase } from '@/lib/sales-accounts';
import { sendInvoiceEmailSafely } from '@/lib/invoice-email';
import { collectionMethod, type InvoicePayment } from '@/lib/invoice-payment';
import { registerInvoiceCollection } from '@/lib/receivable-collection';
import { recordUsage } from '@/lib/usage-admin';
import { applyMovesInTx, postSaleCostSafely, readKardexConfigInTx } from '@/lib/kardex-admin';
import { addDocCost, type DocCost } from '@/lib/kardex';
import { baseQuantity } from '@/lib/presentations';

/**
 * Ciclo de la factura electrónica (opción "asiento al autorizarse"):
 *
 * 1. Borrador: sin asiento, sin mover stock, sin cuenta por cobrar (saldoPendiente 0).
 * 2. Emitir: antes de enviar al SRI se RESERVA el stock (si no alcanza, no se envía).
 * 3. Autorizada (al emitir o por la cola de reintentos): asiento Cuentas por cobrar /
 *    Ventas / IVA y nace la cuenta por cobrar. Idempotente.
 * 4. Rechazada (DEVUELTA, NO AUTORIZADO): el stock reservado vuelve al inventario.
 *
 * Borradores antiguos (creados antes de este cambio) ya tienen asiento y ya descontaron
 * stock: se reconocen por journalEntryId y no se vuelven a contabilizar ni a descontar.
 */

const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const fromCents = (cents: number) => cents / 100;

type StockGroup = { productoId: string; cantidad: number; nombre: string };

export function invoiceStockGroups(items: unknown): StockGroup[] {
  const groups = new Map<string, StockGroup>();
  for (const item of Array.isArray(items) ? items : []) {
    const id = String((item as any)?.productoId || '').trim();
    if (!id) continue;
    const group = groups.get(id) ?? { productoId: id, cantidad: 0, nombre: String((item as any)?.descripcion || id) };
    // En la unidad base: 3 sacos de 25 kg son 75 kg (H-05).
    group.cantidad += baseQuantity(item as any);
    groups.set(id, group);
  }
  return Array.from(groups.values());
}

/** Factura antigua ya contabilizada y con stock descontado al crearse. */
export const isLegacyPostedDraft = (invoice: Record<string, any>) => Boolean(invoice.journalEntryId) && !invoice.stockReservado;

/**
 * Dentro de la transacción de emisión: lee el stock y devuelve la función que lo
 * descuenta. Debe llamarse ANTES de cualquier escritura (regla de Firestore).
 * Lanza HttpError 400 si no alcanza: así no se envía al SRI una venta sin mercadería.
 */
export async function reserveInvoiceStockInTx(
  tx: Transaction,
  companyRef: DocumentReference,
  invoice: Record<string, any>
): Promise<{ apply: (invoiceRef: DocumentReference) => void }> {
  if (invoice.stockReservado || isLegacyPostedDraft(invoice)) return { apply: () => undefined };
  const groups = invoiceStockGroups(invoice.items);
  const kardex = groups.length ? await readKardexConfigInTx(tx, companyRef) : { activo: false, permitirStockNegativo: false };
  const snaps = await Promise.all(groups.map((g) => tx.get(companyRef.collection('productos').doc(g.productoId))));
  snaps.forEach((snap, index) => {
    const group = groups[index];
    if (!snap.exists) {
      throw new HttpError(`El producto ${group.nombre} ya no existe en el inventario.`, 400, 'STOCK_PRODUCTO');
    }
    if (!kardex.permitirStockNegativo && !isServiceProduct(snap.data()) && (Number(snap.data()?.cantidad) || 0) + 1e-6 < group.cantidad) {
      throw new HttpError(`No hay stock suficiente para emitir ${group.nombre}.`, 400, 'STOCK_INSUFICIENTE');
    }
  });
  // Los servicios no llevan stock ni costo (H-17). Se anotan en la factura para que un rechazo del SRI
  // no «devuelva» unidades que nunca salieron.
  const servicios = snaps.filter((snap) => isServiceProduct(snap.data())).map((snap) => snap.id);
  return {
    apply: (invoiceRef) => {
      const costo: DocCost = {};
      snaps.forEach((snap, index) => {
        if (servicios.includes(snap.id)) return;
        if (kardex.activo) {
          // Kardex (ítem 59): sale al costo promedio; el costo queda en la factura para su asiento.
          const plan = applyMovesInTx(tx, snap, [saleOp(invoice, invoiceRef.id, groups[index].cantidad)], 'sistema');
          addDocCost(costo, snap.id, plan.steps[0]);
          return;
        }
        tx.update(snap.ref, {
          cantidad: (Number(snap.data()?.cantidad) || 0) - groups[index].cantidad,
          updated_at: new Date().toISOString(),
        });
      });
      tx.update(invoiceRef, {
        stockReservado: true,
        stockReservadoAt: new Date().toISOString(),
        serviciosSinStock: servicios,
        ...(kardex.activo ? { kardexCosto: costo } : {}),
      });
    },
  };
}

function saleOp(invoice: Record<string, any>, invoiceId: string, cantidad: number) {
  return {
    tipo: 'venta' as const,
    cantidad,
    fecha: String(invoice.fechaEmision || '').slice(0, 10),
    documento: `Factura ${invoice.numero || invoiceId}`,
    detalle: String(invoice.clienteNombre || ''),
    origen: { module: 'facturas', id: invoiceId },
  };
}

export async function releaseInvoiceStock(companyId: string, invoiceId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const invoiceRef = companyRef.collection('facturas').doc(invoiceId);
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(invoiceRef);
    const invoice = snap.data();
    // Ruta Mayorista: la mercadería ya se entregó caminando; un rechazo del SRI
    // no la devuelve al inventario (la política tributaria se define en Fase 4).
    if (!invoice?.stockReservado || invoice.journalEntryId || invoice.canal === 'ruta') return;
    const groups = invoiceStockGroups(invoice.items);
    const kardex = await readKardexConfigInTx(tx, companyRef);
    const productos = await Promise.all(groups.map((g) => tx.get(companyRef.collection('productos').doc(g.productoId))));
    const costo = (invoice.kardexCosto ?? {}) as DocCost;
    productos.forEach((producto, index) => {
      if (!producto.exists) return;
      if (Array.isArray(invoice.serviciosSinStock) && invoice.serviciosSinStock.includes(producto.id)) return;
      if (kardex.activo) {
        // Vuelve al mismo costo con que salió (si salió antes de activar el Kardex, al promedio actual).
        const salio = costo[producto.id];
        applyMovesInTx(
          tx,
          producto,
          [
            {
              tipo: 'venta_liberada',
              cantidad: groups[index].cantidad,
              ...(salio && salio.cantidad > 0 ? { costo: salio.total / salio.cantidad, total: salio.cantidad === groups[index].cantidad ? salio.total : undefined } : {}),
              fecha: String(invoice.fechaEmision || '').slice(0, 10),
              documento: `Factura ${invoice.numero || invoiceId}`,
              detalle: 'No autorizada por el SRI: vuelve al stock',
              origen: { module: 'facturas', id: invoiceId },
            },
          ],
          'sistema'
        );
        return;
      }
      tx.update(producto.ref, {
        cantidad: (Number(producto.data()?.cantidad) || 0) + groups[index].cantidad,
        updated_at: new Date().toISOString(),
      });
    });
    tx.update(invoiceRef, { stockReservado: false, stockLiberadoAt: new Date().toISOString(), kardexCosto: FieldValue.delete() });
  });
}

/** Revisa que existan las cuentas antes de enviar al SRI (después ya no se puede frenar). */
export async function assertSalesAccountsReady(companyId: string, ivaTotal: number) {
  const accounts = await findSalesAccounts(companyId);
  if (!accounts.receivable || !accounts.sales || (toCents(ivaTotal) > 0 && !accounts.iva)) {
    throw new HttpError('Faltan cuentas contables para Cuentas por Cobrar, Ventas o IVA en ventas.', 400, 'CUENTAS_VENTAS');
  }
  return accounts;
}

/**
 * Asiento de la factura autorizada y alta de la cuenta por cobrar. Idempotente.
 * Si la factura no reservó stock (p. ej. autorizada sin pasar por "Emitir"), lo
 * descuenta aquí aunque quede negativo: el SRI ya la autorizó.
 */
export async function postInvoiceAccounting(companyId: string, invoiceId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const invoiceRef = companyRef.collection('facturas').doc(invoiceId);
  const previa = (await invoiceRef.get()).data();
  if (!previa) return { contabilizada: false, motivo: 'Factura no encontrada.' };
  if (previa.journalEntryId) return { contabilizada: true, journalEntryId: previa.journalEntryId as string };

  const itemsPrevios = Array.isArray(previa.items) ? previa.items : [];
  const [accounts, costCenters, servicios] = await Promise.all([
    findSalesAccounts(companyId),
    loadCostCenters(companyId),
    serviceProductIds(companyId, itemsPrevios.map((i: any) => String(i?.productoId || ''))),
  ]);
  const entryRef = companyRef.collection('journal_entries').doc();
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(invoiceRef);
    const invoice = snap.data();
    if (!invoice) return { contabilizada: false, motivo: 'Factura no encontrada.' };
    if (invoice.journalEntryId) return { contabilizada: true, journalEntryId: invoice.journalEntryId as string };

    const groups = invoice.stockReservado ? [] : invoiceStockGroups(invoice.items);
    const kardex = groups.length ? await readKardexConfigInTx(tx, companyRef) : { activo: false, permitirStockNegativo: false };
    const productos = await Promise.all(groups.map((g) => tx.get(companyRef.collection('productos').doc(g.productoId))));

    const total = toCents(invoice.total);
    const base = toCents(invoice.subtotal);
    const iva = toCents(invoice.ivaTotal);
    if (!accounts.receivable || !accounts.sales || (iva > 0 && !accounts.iva)) {
      tx.update(invoiceRef, {
        accountingStatus: 'error',
        accountingError: 'Faltan cuentas contables para Cuentas por Cobrar, Ventas o IVA en ventas.',
      });
      return { contabilizada: false, motivo: 'Faltan cuentas contables de ventas.' };
    }
    if (base + iva !== total) throw new Error(`El asiento de la factura ${invoice.numero} está descuadrado.`);
    // Centro de costo (ítem 65): el que guardó la factura o el de por defecto; nunca bloquea la autorización.
    const centroCostoId = centerForPosting(costCenters.centers, costCenters.defaults, 'sales', invoice.centroCostoId);

    const lines = [
      {
        accountId: accounts.receivable.id,
        accountCode: accounts.receivable.code || accounts.receivable.id,
        accountName: accounts.receivable.name || 'Cuentas por Cobrar',
        debe: fromCents(total),
        haber: 0,
      },
      // Ventas por tarifa de IVA y servicios (H-15): cada base a su cuenta de ingresos.
      ...splitSalesBase(
        accounts,
        (Array.isArray(invoice.items) ? invoice.items : []).map((i: any) => ({
          base: i?.base,
          tarifaIva: i?.tarifaIva,
          esServicio: servicios.has(String(i?.productoId || '')),
        })),
        base
      ).map((g) => ({
        accountId: g.account.id,
        accountCode: g.account.code || g.account.id,
        accountName: g.account.name || 'Ventas',
        debe: 0,
        haber: fromCents(g.cents),
        ...(centroCostoId ? { centroCostoId } : {}),
      })),
      ...(iva > 0 && accounts.iva
        ? [
            {
              accountId: accounts.iva.id,
              accountCode: accounts.iva.code || accounts.iva.id,
              accountName: accounts.iva.name || 'IVA en ventas',
              debe: 0,
              haber: fromCents(iva),
            },
          ]
        : []),
    ];

    tx.set(entryRef, {
      companyId,
      date: invoice.fechaEmision,
      description: `Factura a cliente ${invoice.clienteNombre || ''} ${invoice.numero}`,
      status: 'POSTED',
      reference: { module: 'facturacion', operationId: invoiceId },
      ref: { module: 'facturacion', operationId: invoiceId },
      totals: { debe: fromCents(total), haber: fromCents(total) },
      lineCount: lines.length,
      isBalanced: true,
      validationErrors: [],
      createdBy: 'sistema',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    for (const line of lines) {
      tx.set(companyRef.collection('journal_lines').doc(), {
        entryId: entryRef.id,
        ...line,
        detalle: `Factura ${invoice.numero}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    const costo: DocCost = {};
    productos.forEach((producto, index) => {
      if (!producto.exists || isServiceProduct(producto.data())) return;
      if (kardex.activo) {
        const plan = applyMovesInTx(tx, producto, [saleOp(invoice, invoiceId, groups[index].cantidad)], 'sistema');
        addDocCost(costo, producto.id, plan.steps[0]);
        return;
      }
      tx.update(producto.ref, {
        cantidad: (Number(producto.data()?.cantidad) || 0) - groups[index].cantidad,
        updated_at: new Date().toISOString(),
      });
    });

    const saldo = invoiceBalanceCents(invoice);
    tx.update(invoiceRef, {
      journalEntryId: entryRef.id,
      centroCostoId,
      accountingStatus: 'contabilizado',
      accountingError: FieldValue.delete(),
      ...(groups.length ? { stockReservado: true } : {}),
      ...(Object.keys(costo).length ? { kardexCosto: costo } : {}),
      saldoPendiente: fromCents(saldo),
      estadoPago: saldo <= 1 ? 'Pagada' : 'Pendiente',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { contabilizada: true, journalEntryId: entryRef.id };
  });
}

/** Tras la autorización (emisión o reintento): asiento y correo. Nunca lanza. */
export async function onInvoiceAuthorizedSafely(companyId: string, invoiceId: string) {
  let contabilidad: { contabilizada: boolean; journalEntryId?: string; motivo?: string } = { contabilizada: false };
  try {
    contabilidad = await postInvoiceAccounting(companyId, invoiceId);
  } catch (error) {
    console.error('No se pudo contabilizar la factura autorizada:', (error as Error).message);
    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('facturas')
      .doc(invoiceId)
      .set({ accountingStatus: 'error', accountingError: (error as Error).message.slice(0, 300) }, { merge: true })
      .catch(() => undefined);
  }
  const cobro = contabilidad.contabilizada ? await registerCashSaleCollection(companyId, invoiceId) : null;
  // Kardex (ítem 59): asiento de costo de ventas por lo que salió del inventario.
  if (contabilidad.contabilizada) await postSaleCostSafely(companyId, invoiceId);
  const correo = await sendInvoiceEmailSafely(companyId, invoiceId);
  await recordUsage(companyId, 'factura_autorizada');
  return { contabilidad, cobro, correo };
}

/**
 * Venta de contado: al autorizarse se registra el cobro por el total con el medio
 * elegido (efectivo → Caja; tarjeta, transferencia o cheque → Bancos). Una sola vez.
 * Nunca lanza: si falla, la factura queda por cobrar y se puede cobrar a mano.
 */
export async function registerCashSaleCollection(companyId: string, invoiceId: string) {
  try {
    const invoice = (await adminDb.collection('companies').doc(companyId).collection('facturas').doc(invoiceId).get()).data();
    const pago = invoice?.pago as InvoicePayment | undefined;
    if (!invoice || pago?.condicion !== 'contado' || invoice.cobroContadoRegistrado) return null;
    const pendiente = Number(invoice.saldoPendiente) || 0;
    if (pendiente <= 0) return null;
    return await registerInvoiceCollection({
      companyId,
      facturaId: invoiceId,
      amount: pendiente,
      date: String(invoice.fechaEmision || '').slice(0, 10),
      method: collectionMethod(pago.medio),
      reference: 'Cobro de contado al autorizarse la factura',
      uid: 'sistema',
      origen: 'contado',
    });
  } catch (error) {
    console.error('No se pudo registrar el cobro de contado:', (error as Error).message);
    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('facturas')
      .doc(invoiceId)
      .set({ cobroContadoError: (error as Error).message.slice(0, 300) }, { merge: true })
      .catch(() => undefined);
    return null;
  }
}

/** Tras un rechazo definitivo del SRI: libera el stock. Nunca lanza. */
export async function onInvoiceRejectedSafely(companyId: string, invoiceId: string) {
  try {
    await releaseInvoiceStock(companyId, invoiceId);
  } catch (error) {
    console.error('No se pudo liberar el stock de la factura rechazada:', (error as Error).message);
  }
}
