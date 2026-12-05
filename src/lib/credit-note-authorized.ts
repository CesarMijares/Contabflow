import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { findSalesAccounts } from '@/lib/sales-accounts';
import { sendCreditNoteEmailSafely } from '@/lib/invoice-email';

/**
 * Lo que pasa cuando el SRI autoriza una nota de crédito:
 * 1. Asiento contable que reversa la venta: Debe Ventas e IVA en ventas, Haber Cuentas por cobrar.
 * 2. La factura modificada baja su saldo (notasCreditoTotal y saldoPendiente).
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

    const total = toCents(nota.total);
    const base = toCents(nota.subtotal);
    const iva = toCents(nota.ivaTotal);
    const lines = [
      {
        accountId: accounts.sales!.id,
        accountCode: accounts.sales!.code || accounts.sales!.id,
        accountName: accounts.sales!.name || 'Ventas',
        debe: fromCents(base),
        haber: 0,
      },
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
      const saldo = Math.max(toCents(factura.total) - toCents(factura.cobrosTotal) - acreditado, 0);
      tx.update(facturaRef, {
        notasCreditoTotal: fromCents(acreditado),
        saldoPendiente: fromCents(saldo),
        estadoPago: saldo <= 1 ? 'Pagada' : factura.estadoPago || 'Pendiente',
        notasCredito: FieldValue.arrayUnion({ id: notaId, numero: nota.numero, total: fromCents(total) }),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    tx.update(notaRef, {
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
  const correo = await sendCreditNoteEmailSafely(companyId, notaId);
  return { contabilidad, correo };
}
