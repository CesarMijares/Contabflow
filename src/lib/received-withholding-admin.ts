import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { HttpError } from '@/lib/http-error';
import { invoiceBalanceCents, invoiceHasReceivable } from '@/lib/invoice-status';
import { documentNumber, normalizeReceivedLines, withholdingAuthorization } from '@/lib/received-withholding';
import { accountType, findSalesAccounts, loadAccounts, normalizeText, type AccountData } from '@/lib/sales-accounts';

/**
 * Registra la retención que hizo el cliente (H-25): Debe crédito tributario de renta e IVA,
 * Haber Cuentas por cobrar. Se guarda como un abono de la factura (`method: 'retencion'` en
 * payments_receivable), así el saldo, el detalle, el respaldo y el reverso funcionan igual que un cobro.
 */
export const WITHHOLDING_METHOD = 'retencion';

const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const fromCents = (cents: number) => cents / 100;

const CUENTAS = {
  renta: { id: 'retenciones_recibidas_renta', code: '1350', name: 'Retenciones de renta que nos efectuaron', systemKey: 'retencion_recibida_renta' },
  iva: { id: 'retenciones_recibidas_iva', code: '1360', name: 'Retenciones de IVA que nos efectuaron', systemKey: 'retencion_recibida_iva' },
} as const;

/** La cuenta de activo del plan («Crédito tributario IR por retenciones recibidas»…); si no hay, se crea. */
async function ensureCreditAccount(companyId: string, tipo: 'renta' | 'iva', accounts: AccountData[]): Promise<AccountData> {
  const def = CUENTAS[tipo];
  const found = accounts.find((a) => {
    if (a.systemKey === def.systemKey) return true;
    const name = normalizeText(String(a.name || ''));
    if (accountType(a) !== 'ASSET' || !name.includes('retencion')) return false;
    return tipo === 'iva' ? /\biva\b/.test(name) : !/\biva\b/.test(name) && /\b(ir|renta|fuente)\b/.test(name);
  });
  if (found) return found;
  await adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').doc(def.id).set(
    {
      code: def.code,
      name: def.name,
      type: 'ASSET',
      nature: 'DEBIT',
      financialGroup: 'CURRENT_ASSET',
      parentId: null,
      balance: 0,
      isActive: true,
      acceptsEntries: true,
      systemKey: def.systemKey,
      companyId,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: 'sistema',
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return { id: def.id, code: def.code, name: def.name, type: 'ASSET' };
}

export type ReceivedWithholdingInput = {
  companyId: string;
  facturaId: string;
  numero: unknown;
  fecha: unknown;
  autorizacion: unknown;
  lineas: unknown;
  uid: string;
  userEmail?: string;
};

export async function registerReceivedWithholding(input: ReceivedWithholdingInput) {
  const { companyId, facturaId } = input;
  const numero = documentNumber(input.numero);
  if (!numero) throw new HttpError('Escribe el número de la retención como 001-001-000000001.', 400);
  const fecha = String(input.fecha ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) throw new HttpError('La fecha de la retención no es válida.', 400);
  if (fecha > hoyEcuador()) throw new HttpError('La fecha de la retención no puede ser futura.', 400);
  const autorizacion = withholdingAuthorization(input.autorizacion);

  const companyRef = adminDb.collection('companies').doc(companyId);
  const invoiceRef = companyRef.collection('facturas').doc(facturaId);
  const previa = (await invoiceRef.get()).data();
  if (!previa) throw new HttpError('La factura no existe.', 404);
  // Se valida antes de crear cuentas: un dato malo no debe dejar nada escrito.
  const totals = normalizeReceivedLines(input.lineas, previa);

  const accounts = await loadAccounts(companyId);
  const receivable = (await findSalesAccounts(companyId)).receivable;
  if (!receivable) throw new HttpError('Falta la cuenta contable Cuentas por cobrar.', 400);
  const renta = totals.totalRenta > 0 ? await ensureCreditAccount(companyId, 'renta', accounts) : null;
  const iva = totals.totalIva > 0 ? await ensureCreditAccount(companyId, 'iva', accounts) : null;

  const entryRef = companyRef.collection('journal_entries').doc();
  const paymentRef = companyRef.collection('payments_receivable').doc();
  const auditRef = companyRef.collection('auditoria').doc();
  const totalCents = toCents(totals.total);

  return adminDb.runTransaction(async (tx) => {
    const [snap, periodo, abonos] = await Promise.all([
      tx.get(invoiceRef),
      tx.get(companyRef.collection('closed_periods').doc(fecha.slice(0, 7))),
      tx.get(companyRef.collection('payments_receivable').where('facturaId', '==', facturaId)),
    ]);
    const invoice = snap.data();
    if (!invoice) throw new HttpError('La factura no existe.', 404);
    if (periodo.exists) throw new HttpError(`El período ${fecha.slice(0, 7)} está cerrado. Reábrelo para registrar la retención.`, 400);
    if (normalizeText(`${invoice.estado || ''} ${invoice.estadoPago || ''} ${invoice.estadoSRI || ''}`).includes('anulad')) {
      throw new HttpError('No se puede registrar una retención sobre una factura anulada.', 400);
    }
    if (!invoiceHasReceivable(invoice)) throw new HttpError('La factura todavía no está autorizada por el SRI.', 400);
    if (invoice.fechaEmision && fecha < String(invoice.fechaEmision).slice(0, 10)) {
      throw new HttpError('La retención no puede ser anterior a la factura.', 400);
    }
    // Una sola retención por factura (O-22). Para corregirla, primero se reversa.
    const vigente = abonos.docs.map((d) => d.data()).find((p) => p.method === WITHHOLDING_METHOD && p.status !== 'reversed');
    if (vigente) {
      throw new HttpError(`Esta factura ya tiene registrada la retención ${vigente.retencion?.numero ?? ''}. Si está mal, revérsala desde la factura y regístrala de nuevo.`, 409);
    }
    const balance = invoice.saldoPendiente != null ? Math.max(toCents(invoice.saldoPendiente), 0) : invoiceBalanceCents(invoice);
    if (totalCents > balance) throw new HttpError(`La retención (${totals.total.toFixed(2)}) supera el saldo de la factura (${fromCents(balance).toFixed(2)}).`, 400);

    const nextBalance = invoiceBalanceCents(invoice, { cobros: totalCents });
    const lines = [
      ...(renta ? [{ account: renta, debe: totals.totalRenta, haber: 0 }] : []),
      ...(iva ? [{ account: iva, debe: totals.totalIva, haber: 0 }] : []),
      { account: receivable, debe: 0, haber: totals.total },
    ];
    const now = FieldValue.serverTimestamp();
    tx.set(entryRef, {
      companyId,
      date: fecha,
      description: `Retención ${numero} recibida de ${invoice.clienteNombre || 'cliente'}${invoice.numero ? ` (factura ${invoice.numero})` : ''}`,
      status: 'POSTED',
      reference: { module: 'accounts_receivable_withholding', operationId: facturaId },
      totals: { debe: totals.total, haber: totals.total },
      createdBy: input.uid,
      createdAt: now,
    });
    for (const { account, debe, haber } of lines) {
      tx.set(companyRef.collection('journal_lines').doc(), {
        entryId: entryRef.id,
        accountId: account.id,
        accountCode: account.code || account.id,
        accountName: account.name || '',
        debe,
        haber,
        createdAt: now,
      });
    }
    tx.set(paymentRef, {
      companyId,
      facturaId,
      clienteId: invoice.clienteId || '',
      clienteNombre: invoice.clienteNombre || '',
      numero: invoice.numero || null,
      amount: totals.total,
      date: fecha,
      method: WITHHOLDING_METHOD,
      reference: numero,
      origen: 'manual',
      retencion: { numero, autorizacion, lineas: totals.lines, totalRenta: totals.totalRenta, totalIva: totals.totalIva },
      journalEntryId: entryRef.id,
      createdBy: input.uid,
      createdAt: now,
    });
    tx.update(invoiceRef, {
      // cobrosTotal es todo lo abonado (así lo resta el saldo); retencionesTotal, la parte que no entró en dinero.
      cobrosTotal: fromCents(toCents(invoice.cobrosTotal) + totalCents),
      retencionesTotal: fromCents(toCents(invoice.retencionesTotal) + totalCents),
      saldoPendiente: fromCents(nextBalance),
      estadoPago: nextBalance <= 1 ? 'Pagada' : 'Pendiente',
      updatedAt: now,
    });
    tx.set(auditRef, {
      userId: input.uid,
      userName: input.userEmail || 'Usuario',
      userEmail: input.userEmail || '',
      userAvatar: '',
      action: 'CREAR',
      module: 'Cuentas por Cobrar',
      description: `Registró la retención ${numero} de ${invoice.clienteNombre || 'cliente'} por ${totals.total.toFixed(2)} con asiento ${entryRef.id}.`,
      createdAt: now,
      updatedAt: now,
    });
    return { paymentId: paymentRef.id, entryId: entryRef.id, total: totals.total, saldoPendiente: fromCents(nextBalance) };
  });
}

/** IVA que nos retuvieron en el mes (casillero 609 del 104). */
export async function receivedVatWithheld(companyId: string, year: number, month: number) {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const snap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('payments_receivable')
    .where('date', '>=', `${ym}-01`)
    .where('date', '<=', `${ym}-31`)
    .get();
  return fromCents(
    snap.docs
      .map((d) => d.data())
      .filter((p) => p.method === WITHHOLDING_METHOD && p.status !== 'reversed')
      .reduce((s, p) => s + toCents(p.retencion?.totalIva), 0)
  );
}
