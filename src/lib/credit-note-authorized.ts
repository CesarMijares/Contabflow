import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { isServiceProduct, findSalesAccounts, serviceProductIds, splitSalesBase } from '@/lib/sales-accounts';
import { invoiceBalanceCents } from '@/lib/invoice-status';
import { sendCreditNoteEmailSafely } from '@/lib/invoice-email';
import { applyMovesInTx, postReturnCostSafely, readKardexConfigInTx } from '@/lib/kardex-admin';
import { addDocCost, returnCost, type DocCost } from '@/lib/kardex';
import { baseQuantity } from '@/lib/presentations';

/**
 * Lo que pasa cuando el SRI autoriza una nota de crédito:
 * 1. Asiento contable que reversa la venta: Debe Ventas e IVA en ventas, Haber Cuentas por cobrar.
 * 2. La factura modificada baja su saldo (notasCreditoTotal y saldoPendiente).
 * 2b. En devolución o anulación, los productos devueltos regresan al inventario.
 * 3. Se envía al cliente el RIDE y el XML por correo.
 *
 * Es idempotente: si la nota ya tiene asiento, no se vuelve a contabilizar (la emisión y
 * la cola de reintentos pueden llegar a llamarlo dos veces).
 */

const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const fromCents = (cents: number) => cents / 100;

export type CreditNoteAuthorizedResult = {
  contabilizada: boolean;
  journalEntryId?: string;
  motivo?: string;
};

export async function postCreditNoteAccounting(companyId: string, notaId: string): Promise<CreditNoteAuthorizedResult> {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const notaRef = companyRef.collection('notasCredito').doc(notaId);
  const notaPrev = (await notaRef.get()).data();
  if (!notaPrev) return { contabilizada: false, motivo: 'Nota de crédito no encontrada.' };
  if (notaPrev.journalEntryId) return { contabilizada: true, journalEntryId: notaPrev.journalEntryId };

  const accounts = await findSalesAccounts(companyId);
  const servicios = accounts.returns
    ? new Set<string>()
    : await serviceProductIds(companyId, (Array.isArray(notaPrev.items) ? notaPrev.items : []).map((i: any) => String(i?.productoId || '')));
  const ivaCents = toCents(notaPrev.ivaTotal);
  if (!accounts.receivable || !accounts.sales || (ivaCents > 0 && !accounts.iva)) {
    await notaRef.set(
      { accountingStatus: 'pendiente', accountingError: 'Faltan cuentas de Cuentas por cobrar, Ventas o IVA en ventas.' },
      { merge: true }
    );
    return { contabilizada: false, motivo: 'Faltan cuentas contables de ventas.' };
  }

  const entryRef = companyRef.collection('journal_entries').doc();
  return adminDb.runTransaction(async (tx) => {
    const notaSnap = await tx.get(notaRef);
    const nota = notaSnap.data();
    if (!nota) return { contabilizada: false, motivo: 'Nota de crédito no encontrada.' };
    if (nota.journalEntryId) return { contabilizada: true, journalEntryId: nota.journalEntryId as string };

    const facturaRef = nota.facturaId ? companyRef.collection('facturas').doc(String(nota.facturaId)) : null;
    const facturaSnap = facturaRef ? await tx.get(facturaRef) : null;

    // Devolución de mercadería: se suma al stock lo devuelto (una sola vez).
    const devoluciones = new Map<string, number>();
    if (nota.devuelveInventario && !nota.inventarioDevuelto) {
      for (const item of Array.isArray(nota.items) ? nota.items : []) {
        const id = String(item?.productoId || '').trim();
        if (id) devoluciones.set(id, (devoluciones.get(id) ?? 0) + baseQuantity(item));
      }
    }
    const productos = await Promise.all(
      Array.from(devoluciones.keys()).map(async (id) => {
        const ref = companyRef.collection('productos').doc(id);
        return { id, ref, snap: await tx.get(ref) };
      })
    );
    const kardex = devoluciones.size ? await readKardexConfigInTx(tx, companyRef) : { activo: false };

    const total = toCents(nota.total);
    const base = toCents(nota.subtotal);
    const iva = toCents(nota.ivaTotal);
    // Misma venta, mismo centro (ítem 65): la devolución resta del centro de la factura que corrige.
    const centroCostoId = String(facturaSnap?.data()?.centroCostoId ?? '').trim();
    const lines = [
      // Devolución (H-15): a «(-) Devoluciones y descuentos en ventas» si el plan la tiene; si no, resta de la
      // misma cuenta de ventas (por tarifa o servicio) que usó la factura.
      ...(accounts.returns
        ? [{ account: accounts.returns, cents: base }]
        : splitSalesBase(
            accounts,
            (Array.isArray(nota.items) ? nota.items : []).map((i: any) => ({
              base: i?.base ?? (Number(i?.cantidad) || 0) * (Number(i?.precioUnitario) || 0) * (1 - (Number(i?.descuento) || 0) / 100),
              tarifaIva: i?.tarifaIva,
              esServicio: servicios.has(String(i?.productoId || '')),
            })),
            base
          )
      ).map((g) => ({
        accountId: g.account.id,
        accountCode: g.account.code || g.account.id,
        accountName: g.account.name || 'Ventas',
        debe: fromCents(g.cents),
        haber: 0,
        ...(centroCostoId ? { centroCostoId } : {}),
      })),
      ...(iva > 0
        ? [
            {
              accountId: accounts.iva!.id,
              accountCode: accounts.iva!.code || accounts.iva!.id,
              accountName: accounts.iva!.name || 'IVA en ventas',
              debe: fromCents(iva),
              haber: 0,
            },
          ]
        : []),
      {
        accountId: accounts.receivable!.id,
        accountCode: accounts.receivable!.code || accounts.receivable!.id,
        accountName: accounts.receivable!.name || 'Cuentas por cobrar',
        debe: 0,
        haber: fromCents(total),
      },
    ];
    if (base + iva !== total) {
      throw new Error(`El asiento de la nota de crédito ${nota.numero} está descuadrado.`);
    }

    const descripcion = `Nota de crédito ${nota.numero} a ${nota.clienteNombre || 'cliente'} (factura ${nota.docModificado?.numero || ''})`;
    tx.set(entryRef, {
      companyId,
      date: nota.fechaEmision,
      description: descripcion,
      status: 'POSTED',
      reference: { module: 'notas-credito', operationId: notaId },
      ref: { module: 'notas-credito', operationId: notaId },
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
        detalle: `Nota de crédito ${nota.numero}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    if (facturaRef && facturaSnap?.exists) {
      const factura = facturaSnap.data() ?? {};
      const acreditado = toCents(factura.notasCreditoTotal) + total;
      const saldo = invoiceBalanceCents(factura, { notasCredito: total });
      tx.update(facturaRef, {
        notasCreditoTotal: fromCents(acreditado),
        saldoPendiente: fromCents(saldo),
        estadoPago: saldo <= 1 ? 'Pagada' : factura.estadoPago || 'Pendiente',
        notasCredito: FieldValue.arrayUnion({ id: notaId, numero: nota.numero, total: fromCents(total) }),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    // Kardex (ítem 59): lo devuelto entra al costo con que salió en la factura.
    const factura = facturaSnap?.data() ?? {};
    const salioFactura = (factura.kardexCosto ?? {}) as DocCost;
    const devueltoAntes = (factura.kardexDevuelto ?? {}) as DocCost;
    const costoNota: DocCost = {};
    for (const { id, ref, snap } of productos) {
      // Si el producto se borró, no se recrea: la devolución queda anotada en la nota.
      if (!snap.exists) continue;
      // Un servicio no vuelve al inventario (H-17).
      if (isServiceProduct(snap.data())) continue;
      if (kardex.activo) {
        const c = returnCost(salioFactura[id], devueltoAntes[id], devoluciones.get(id) ?? 0);
        const cantidad = devoluciones.get(id) ?? 0;
        if (!(cantidad > 0)) continue;
        const plan = applyMovesInTx(
          tx,
          snap,
          [
            {
              tipo: 'devolucion_venta',
              cantidad,
              // Si la factura salió antes del Kardex, la devolución entra al costo promedio actual.
              ...(c && c.cantidad === cantidad ? { costo: c.costo, total: c.total } : {}),
              fecha: String(nota.fechaEmision || '').slice(0, 10),
              documento: `N. crédito ${nota.numero || notaId}`,
              detalle: `Devolución de la factura ${nota.docModificado?.numero || ''}`.trim(),
              origen: { module: 'notasCredito', id: notaId },
            },
          ],
          'sistema'
        );
        addDocCost(costoNota, id, plan.steps[0]);
        continue;
      }
      tx.update(ref, {
        cantidad: (Number(snap.data()?.cantidad) || 0) + (devoluciones.get(id) ?? 0),
        updated_at: new Date().toISOString(),
      });
    }

    if (Object.keys(costoNota).length && facturaRef && facturaSnap?.exists) {
      const acumulado: DocCost = { ...devueltoAntes };
      for (const [id, c] of Object.entries(costoNota)) {
        const prev = acumulado[id] ?? { cantidad: 0, total: 0 };
        acumulado[id] = { cantidad: prev.cantidad + c.cantidad, total: Math.round((prev.total + c.total) * 100) / 100 };
      }
      tx.update(facturaRef, { kardexDevuelto: acumulado });
    }

    tx.update(notaRef, {
      ...(Object.keys(costoNota).length ? { kardexCosto: costoNota } : {}),
      ...(devoluciones.size
        ? {
            inventarioDevuelto: true,
            inventarioDevueltoDetalle: productos.map(({ id, snap }) => ({
              productoId: id,
              cantidad: devoluciones.get(id) ?? 0,
              aplicado: snap.exists && !isServiceProduct(snap.data()),
            })),
          }
        : {}),
      journalEntryId: entryRef.id,
      accountingStatus: 'contabilizado',
      accountingError: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { contabilizada: true, journalEntryId: entryRef.id };
  });
}

/** Para llamar tras la autorización (emisión o reintento): nunca lanza. */
export async function onCreditNoteAuthorizedSafely(companyId: string, notaId: string) {
  let contabilidad: CreditNoteAuthorizedResult = { contabilizada: false };
  try {
    contabilidad = await postCreditNoteAccounting(companyId, notaId);
  } catch (error) {
    console.error('No se pudo contabilizar la nota de crédito:', (error as Error).message);
    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('notasCredito')
      .doc(notaId)
      .set({ accountingStatus: 'error', accountingError: (error as Error).message.slice(0, 300) }, { merge: true })
      .catch(() => undefined);
  }
  if (contabilidad.contabilizada) await postReturnCostSafely(companyId, notaId);
  const correo = await sendCreditNoteEmailSafely(companyId, notaId);
  return { contabilidad, correo };
}
