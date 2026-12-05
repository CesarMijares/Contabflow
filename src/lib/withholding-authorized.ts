import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { findAccount, normalizeText, type AccountData } from '@/lib/sales-accounts';
import { purchaseBalanceCents } from '@/lib/withholding';
import { sendDocumentEmail } from '@/lib/invoice-email';

/**
 * Cuando el SRI autoriza un comprobante de retención:
 * 1. Asiento: Debe Cuentas por pagar (total retenido); Haber Retenciones por enterar (renta e IVA).
 * 2. La compra baja su saldo por pagar (retencionesTotal) y guarda los valores para el ATS.
 * 3. Correo al proveedor con RIDE y XML.
 * Idempotente: si ya tiene asiento, no se repite.
 */

const toCents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const fromCents = (cents: number) => cents / 100;

/*
 * Las cuentas se llaman "por enterar" a propósito: el buscador de la cuenta de IVA en ventas
 * toma cualquier pasivo con "iva" y "pagar", y no debe confundirse con estas.
 */
const CUENTAS_RETENCION = {
  renta: { id: 'retenciones_renta', code: '2150', name: 'Retenciones en la fuente de renta por enterar', systemKey: 'retencion_renta' },
  iva: { id: 'retenciones_iva', code: '2160', name: 'Retenciones de IVA por enterar', systemKey: 'retencion_iva' },
} as const;

async function ensureWithholdingAccount(companyId: string, tipo: 'renta' | 'iva'): Promise<AccountData> {
  const def = CUENTAS_RETENCION[tipo];
  const existente = await findAccount(companyId, (a) => {
    if ((a as any).systemKey === def.systemKey) return true;
    if (a.type && a.type !== 'LIABILITY') return false;
    const name = normalizeText(String(a.name || ''));
    if (!name.includes('retencion') || name.includes('recibid')) return false;
    return tipo === 'iva' ? name.includes('iva') : !name.includes('iva') && (name.includes('renta') || name.includes('fuente'));
  });
  if (existente) return existente;
  const ref = adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').doc(def.id);
  await ref.set(
    {
      code: def.code,
      name: def.name,
      type: 'LIABILITY',
      nature: 'CREDIT',
      financialGroup: 'CURRENT_LIABILITY',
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
  return { id: def.id, code: def.code, name: def.name, type: 'LIABILITY' };
}

export async function postWithholdingAccounting(companyId: string, retencionId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const retRef = companyRef.collection('retenciones').doc(retencionId);
  const previa = (await retRef.get()).data();
  if (!previa) return { contabilizada: false, motivo: 'Retención no encontrada.' };
  if (previa.journalEntryId) return { contabilizada: true, journalEntryId: previa.journalEntryId as string };

  const payable = await findAccount(companyId, (a) => {
    const name = normalizeText(String(a.name || ''));
    return name.includes('cuentas por pagar') || name.includes('proveedores');
  });
  if (!payable) {
    await retRef.set({ accountingStatus: 'pendiente', accountingError: 'Falta la cuenta Cuentas por pagar.' }, { merge: true });
    return { contabilizada: false, motivo: 'Falta la cuenta Cuentas por pagar.' };
  }
  const renta = toCents(previa.totalRenta) > 0 ? await ensureWithholdingAccount(companyId, 'renta') : null;
  const iva = toCents(previa.totalIva) > 0 ? await ensureWithholdingAccount(companyId, 'iva') : null;

  const entryRef = companyRef.collection('journal_entries').doc();
  return adminDb.runTransaction(async (tx) => {
    const ret = (await tx.get(retRef)).data();
    if (!ret) return { contabilizada: false, motivo: 'Retención no encontrada.' };
    if (ret.journalEntryId) return { contabilizada: true, journalEntryId: ret.journalEntryId as string };
    const compraRef = companyRef.collection('compras').doc(String(ret.compraId));
    const compraSnap = await tx.get(compraRef);

    const rentaCents = toCents(ret.totalRenta);
    const ivaCents = toCents(ret.totalIva);
    const total = toCents(ret.total);
    if (rentaCents + ivaCents !== total) throw new Error(`El asiento de la retención ${ret.numero} está descuadrado.`);

    const lines = [
      { accountId: payable.id, accountCode: payable.code || payable.id, accountName: payable.name || 'Cuentas por pagar', debe: fromCents(total), haber: 0 },
      ...(rentaCents > 0 && renta
        ? [{ accountId: renta.id, accountCode: renta.code || renta.id, accountName: renta.name || 'Retenciones renta', debe: 0, haber: fromCents(rentaCents) }]
        : []),
      ...(ivaCents > 0 && iva
        ? [{ accountId: iva.id, accountCode: iva.code || iva.id, accountName: iva.name || 'Retenciones IVA', debe: 0, haber: fromCents(ivaCents) }]
        : []),
    ];
    tx.set(entryRef, {
      companyId,
      date: ret.fechaEmision,
      description: `Retención ${ret.numero} a ${ret.proveedorNombre || 'proveedor'} (factura ${ret.docSustento?.numeroVisible || ''})`,
      status: 'POSTED',
      reference: { module: 'retenciones', operationId: retencionId },
      ref: { module: 'retenciones', operationId: retencionId },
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
        detalle: `Retención ${ret.numero}`,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    let aviso: string | null = null;
    if (compraSnap.exists) {
      const compra = compraSnap.data() ?? {};
      const saldoAntes = purchaseBalanceCents(compra);
      if (saldoAntes < total) {
        aviso = 'La compra ya estaba pagada en parte o por completo: revisa el saldo con el proveedor.';
      }
      const actualizada = { ...compra, retencionesTotal: fromCents(toCents(compra.retencionesTotal) + total) };
      const saldo = purchaseBalanceCents(actualizada);
      tx.update(compraRef, {
        retencionesTotal: actualizada.retencionesTotal,
        retencionId,
        retencionNumero: ret.numero,
        // Valores exactos para el ATS (y porcentajes de referencia).
        retIrValor: fromCents(rentaCents),
        retIvaValor: fromCents(ivaCents),
        retIrPct: toCents(compra.subtotal) > 0 ? Math.round((rentaCents / toCents(compra.subtotal)) * 10000) / 100 : 0,
        retIvaPct: toCents(compra.iva) > 0 ? Math.round((ivaCents / toCents(compra.iva)) * 10000) / 100 : 0,
        saldoPendiente: fromCents(saldo),
        ...(saldo === 0 ? { estado: 'Pagada' } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    tx.update(retRef, {
      journalEntryId: entryRef.id,
      accountingStatus: 'contabilizado',
      accountingError: FieldValue.delete(),
      ...(aviso ? { accountingWarning: aviso } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { contabilizada: true, journalEntryId: entryRef.id };
  });
}

export async function onWithholdingAuthorizedSafely(companyId: string, retencionId: string) {
  let contabilidad: { contabilizada: boolean; journalEntryId?: string; motivo?: string } = { contabilizada: false };
  try {
    contabilidad = await postWithholdingAccounting(companyId, retencionId);
  } catch (error) {
    console.error('No se pudo contabilizar la retención:', (error as Error).message);
    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('retenciones')
      .doc(retencionId)
      .set({ accountingStatus: 'error', accountingError: (error as Error).message.slice(0, 300) }, { merge: true })
      .catch(() => undefined);
  }
  let correo = null;
  try {
    correo = await sendDocumentEmail(companyId, 'retenciones', retencionId);
  } catch (error) {
    console.error('No se pudo enviar la retención por correo:', (error as Error).message);
  }
  return { contabilidad, correo };
}

/** Libera la compra si la retención en curso fue rechazada o eliminada. */
export async function releaseWithholdingClaim(companyId: string, compraId: string, retencionId: string) {
  if (!compraId) return;
  const compraRef = adminDb.collection('companies').doc(companyId).collection('compras').doc(compraId);
  await adminDb
    .runTransaction(async (tx) => {
      const compra = (await tx.get(compraRef)).data();
      if (compra?.retencionEnCursoId === retencionId) {
        tx.update(compraRef, { retencionEnCursoId: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
      }
    })
    .catch((error) => console.warn('No se pudo liberar la compra de la retención:', (error as Error).message));
}
