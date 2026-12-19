import { loadCostCenters } from '@/lib/cost-centers-admin';
import { centerForPosting } from '@/lib/cost-centers';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { findAccount, findSalesAccounts, normalizeText } from '@/lib/sales-accounts';
import { invoiceBalanceCents } from '@/lib/invoice-status';
import { sendDocumentEmail } from '@/lib/invoice-email';

/**
 * Cuando el SRI autoriza una nota de débito:
 * 1. Asiento: Debe Cuentas por cobrar (total); Haber otros ingresos (o Ventas) e IVA en ventas.
 * 2. La factura modificada sube su saldo (notasDebitoTotal y saldoPendiente).
 * 3. Correo al cliente con RIDE y XML.
 * Idempotente: si ya tiene asiento, no se repite.
 */

const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const fromCents = (cents: number) => cents / 100;

async function findIncomeAccount(companyId: string) {
  // Preferimos una cuenta de intereses u otros ingresos; si no hay, Ventas.
  const otros = await findAccount(companyId, (a) => {
    const name = normalizeText(String(a.name || ''));
    return (name.includes('interes') && (name.includes('ganad') || name.includes('cobrad'))) || name.includes('otros ingresos');
  });
  return otros;
}

export async function postDebitNoteAccounting(companyId: string, notaId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const notaRef = companyRef.collection('notasDebito').doc(notaId);
  const previa = (await notaRef.get()).data();
  if (!previa) return { contabilizada: false, motivo: 'Nota de débito no encontrada.' };
  if (previa.journalEntryId) return { contabilizada: true, journalEntryId: previa.journalEntryId as string };

  const [{ receivable, sales, iva }, otros] = await Promise.all([findSalesAccounts(companyId), findIncomeAccount(companyId)]);
  const income = otros ?? sales;
  if (!receivable || !income || (toCents(previa.ivaTotal) > 0 && !iva)) {
    await notaRef.set({ accountingStatus: 'pendiente', accountingError: 'Faltan cuentas de Cuentas por cobrar, ingresos o IVA en ventas.' }, { merge: true });
    return { contabilizada: false, motivo: 'Faltan cuentas contables.' };
  }

  const costCenters = await loadCostCenters(companyId);
  const entryRef = companyRef.collection('journal_entries').doc();
  return adminDb.runTransaction(async (tx) => {
    const nota = (await tx.get(notaRef)).data();
    if (!nota) return { contabilizada: false, motivo: 'Nota de débito no encontrada.' };
    if (nota.journalEntryId) return { contabilizada: true, journalEntryId: nota.journalEntryId as string };
    const facturaRef = nota.facturaId ? companyRef.collection('facturas').doc(String(nota.facturaId)) : null;
    const facturaSnap = facturaRef ? await tx.get(facturaRef) : null;

    const total = toCents(nota.total);
    const base = toCents(nota.subtotal);
    const ivaCents = toCents(nota.ivaTotal);
    if (base + ivaCents !== total) throw new Error(`El asiento de la nota de débito ${nota.numero} está descuadrado.`);
    // Centro de costo (ítem 65): el de la factura que modifica; si la factura no tiene, el de por defecto.
    const facturaCentro = facturaSnap?.data()?.centroCostoId;
    const centroCostoId = centerForPosting(costCenters.centers, costCenters.defaults, 'sales', facturaCentro);

    const lines = [
      { accountId: receivable.id, accountCode: receivable.code || receivable.id, accountName: receivable.name || 'Cuentas por cobrar', debe: fromCents(total), haber: 0 },
      { accountId: income.id, accountCode: income.code || income.id, accountName: income.name || 'Otros ingresos', debe: 0, haber: fromCents(base), ...(centroCostoId ? { centroCostoId } : {}) },
      ...(ivaCents > 0 && iva
        ? [{ accountId: iva.id, accountCode: iva.code || iva.id, accountName: iva.name || 'IVA en ventas', debe: 0, haber: fromCents(ivaCents) }]
        : []),
    ];
    tx.set(entryRef, {
      companyId,
      date: nota.fechaEmision,
      description: `Nota de débito ${nota.numero} a ${nota.clienteNombre || 'cliente'} (factura ${nota.docModificado?.numero || ''})`,
      status: 'POSTED',
      reference: { module: 'notas-debito', operationId: notaId },
      ref: { module: 'notas-debito', operationId: notaId },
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
        detalle: `Nota de débito ${nota.numero}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    if (facturaRef && facturaSnap?.exists) {
      const factura = facturaSnap.data() ?? {};
      const saldo = invoiceBalanceCents(factura, { notasDebito: total });
      tx.update(facturaRef, {
        notasDebitoTotal: fromCents(toCents(factura.notasDebitoTotal) + total),
        saldoPendiente: fromCents(saldo),
        estadoPago: saldo <= 1 ? 'Pagada' : 'Pendiente',
        notasDebito: FieldValue.arrayUnion({ id: notaId, numero: nota.numero, total: fromCents(total) }),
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

export async function onDebitNoteAuthorizedSafely(companyId: string, notaId: string) {
  let contabilidad: { contabilizada: boolean; journalEntryId?: string; motivo?: string } = { contabilizada: false };
  try {
    contabilidad = await postDebitNoteAccounting(companyId, notaId);
  } catch (error) {
    console.error('No se pudo contabilizar la nota de débito:', (error as Error).message);
    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('notasDebito')
      .doc(notaId)
      .set({ accountingStatus: 'error', accountingError: (error as Error).message.slice(0, 300) }, { merge: true })
      .catch(() => undefined);
  }
  let correo = null;
  try {
    correo = await sendDocumentEmail(companyId, 'notasDebito', notaId);
  } catch (error) {
    console.error('No se pudo enviar la nota de débito por correo:', (error as Error).message);
  }
  return { contabilidad, correo };
}
