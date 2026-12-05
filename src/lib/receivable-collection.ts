import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { HttpError } from '@/lib/http-error';
import { invoiceHasReceivable } from '@/lib/invoice-status';
import { findAccount, normalizeText } from '@/lib/sales-accounts';

/**
 * Registra un cobro de una factura: asiento Caja/Bancos contra Cuentas por cobrar,
 * pago en payments_receivable y saldo de la factura. Todo en una transacción, leyendo
 * el saldo dentro de ella (dos cobros simultáneos no se pisan).
 */

const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const fromCents = (cents: number) => cents / 100;

export type CollectionInput = {
  companyId: string;
  facturaId: string;
  amount: number;
  date: string;
  /** 'efectivo' va a Caja; cualquier otro medio va a Bancos. */
  method: string;
  reference?: string;
  uid: string;
  userEmail?: string;
  /** 'manual' (pantalla de cobros) o 'contado' (automático al autorizar). */
  origen?: 'manual' | 'contado';
};

export async function registerInvoiceCollection(input: CollectionInput) {
  const { companyId, facturaId, date, method } = input;
  const amountCents = toCents(input.amount);
  if (!companyId || !facturaId || !date || amountCents <= 0) {
    throw new HttpError('companyId, facturaId, fecha y monto son obligatorios.', 400);
  }

  const [receivable, cash, bank] = await Promise.all([
    findAccount(
      companyId,
      (a) => {
        const name = normalizeText(String(a.name || ''));
        return name.includes('cuentas por cobrar') || name.includes('clientes');
      },
      'ASSET'
    ),
    findAccount(
      companyId,
      (a) => {
        const name = normalizeText(String(a.name || ''));
        return name.includes('caja') || name.includes('efectivo');
      },
      'ASSET'
    ),
    findAccount(companyId, (a) => normalizeText(String(a.name || '')).includes('banco'), 'ASSET'),
  ]);
  const collectionAccount = method === 'efectivo' ? cash : bank;
  if (!receivable || !collectionAccount) {
    throw new HttpError('Faltan cuentas contables para Cuentas por Cobrar o la forma de cobro.', 400);
  }

  const companyRef = adminDb.collection('companies').doc(companyId);
  const invoiceRef = companyRef.collection('facturas').doc(facturaId);
  const entryRef = companyRef.collection('journal_entries').doc();
  const paymentRef = companyRef.collection('payments_receivable').doc();
  const auditRef = companyRef.collection('auditoria').doc();
  const amount = fromCents(amountCents);

  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(invoiceRef);
    if (!snap.exists) throw new HttpError('La factura no existe.', 404);
    const invoice = snap.data() ?? {};
    const status = normalizeText(`${invoice.estado || ''} ${invoice.estadoPago || ''} ${invoice.estadoSRI || ''}`);
    if (status.includes('anulad')) throw new HttpError('No se puede cobrar una factura anulada.', 400);
    // Solo existe la cuenta por cobrar cuando la factura está contabilizada.
    // El cobro automático de contado se registra una sola vez.
    if (input.origen === 'contado' && invoice.cobroContadoRegistrado) {
      return { paymentId: null, entryId: null, cobrosTotal: Number(invoice.cobrosTotal) || 0, saldoPendiente: Number(invoice.saldoPendiente) || 0 };
    }
    if (!invoiceHasReceivable(invoice)) {
      throw new HttpError('La factura todavía no está autorizada por el SRI: emítela antes de registrar cobros.', 400);
    }

    const balance =
      invoice.saldoPendiente != null
        ? Math.max(toCents(invoice.saldoPendiente), 0)
        : Math.max(toCents(invoice.total) - toCents(invoice.cobrosTotal) - toCents(invoice.notasCreditoTotal), 0);
    if (amountCents > balance) throw new HttpError('El cobro no puede superar el saldo pendiente.', 400);

    const nextCollected = toCents(invoice.cobrosTotal) + amountCents;
    const nextBalance = Math.max(toCents(invoice.total) - nextCollected - toCents(invoice.notasCreditoTotal), 0);
    const lines = [
      { accountId: collectionAccount.id, accountCode: collectionAccount.code, accountName: collectionAccount.name, debe: amount, haber: 0 },
      { accountId: receivable.id, accountCode: receivable.code, accountName: receivable.name, debe: 0, haber: amount },
    ];

    tx.set(entryRef, {
      companyId,
      date,
      description: `Cobro a cliente ${invoice.clienteNombre || ''}${invoice.numero ? ` factura ${invoice.numero}` : ''}`,
      status: 'POSTED',
      reference: { module: 'accounts_receivable_collection', operationId: facturaId },
      totals: { debe: amount, haber: amount },
      createdBy: input.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    for (const line of lines) {
      tx.set(companyRef.collection('journal_lines').doc(), { entryId: entryRef.id, ...line, createdAt: FieldValue.serverTimestamp() });
    }
    tx.set(paymentRef, {
      companyId,
      facturaId,
      clienteId: invoice.clienteId || '',
      clienteNombre: invoice.clienteNombre || '',
      numero: invoice.numero || null,
      amount,
      date,
      method,
      reference: input.reference || null,
      origen: input.origen ?? 'manual',
      journalEntryId: entryRef.id,
      createdBy: input.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(invoiceRef, {
      cobrosTotal: fromCents(nextCollected),
      saldoPendiente: fromCents(nextBalance),
      estadoPago: nextBalance <= 1 ? 'Pagada' : 'Pendiente',
      lastCollectionAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      ...(input.origen === 'contado' ? { cobroContadoRegistrado: true } : {}),
    });
    tx.set(auditRef, {
      userId: input.uid,
      userName: input.userEmail || (input.origen === 'contado' ? 'Cobro automático de contado' : 'Usuario'),
      userEmail: input.userEmail || '',
      userAvatar: '',
      action: 'COBRAR',
      module: 'Cuentas por Cobrar',
      description: `Registro cobro de ${amount.toFixed(2)} a ${invoice.clienteNombre || 'cliente'} con asiento ${entryRef.id}.`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      paymentId: paymentRef.id,
      entryId: entryRef.id,
      cobrosTotal: fromCents(nextCollected),
      saldoPendiente: fromCents(nextBalance),
    };
  });
}
