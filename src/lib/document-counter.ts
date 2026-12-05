import type { DocumentReference, Transaction } from 'firebase-admin/firestore';

/**
 * Contadores por empresa para numerar documentos internos (borradores de factura,
 * notas de crédito…). Se guardan en companies/{id}/counters/{clave} y se reservan
 * DENTRO de la transacción que crea el documento: si dos usuarios crean a la vez,
 * Firestore reintenta una de las transacciones y cada uno obtiene un número distinto.
 *
 * La primera vez que se usa un contador (empresas que ya tenían documentos), se
 * siembra con el mayor número existente para no repetir los antiguos.
 */
export type CounterSpec = {
  /** Id del documento contador, p. ej. "facturas". */
  key: string;
  /** Subcolección cuyos documentos ya numerados sirven para sembrar el contador. */
  collection: string;
  /** Extrae el número correlativo de un `numero` antiguo; null si no aplica. */
  parseExisting: (numero: string) => number | null;
};

/** Debe llamarse ANTES de cualquier escritura de la transacción (regla de Firestore). */
export async function reserveCounter(
  tx: Transaction,
  companyRef: DocumentReference,
  spec: CounterSpec
): Promise<{ value: number; commit: () => void }> {
  const counterRef = companyRef.collection('counters').doc(spec.key);
  const counterSnap = await tx.get(counterRef);

  let current: number;
  if (counterSnap.exists) {
    current = Number(counterSnap.data()?.value ?? 0);
  } else {
    const existing = await tx.get(companyRef.collection(spec.collection));
    current = existing.size;
    for (const doc of existing.docs) {
      const parsed = spec.parseExisting(String(doc.data()?.numero ?? ''));
      if (parsed !== null && parsed > current) current = parsed;
    }
  }
  if (!Number.isFinite(current) || current < 0) current = 0;

  const value = current + 1;
  return {
    value,
    commit: () =>
      tx.set(counterRef, { value, updatedAt: new Date().toISOString() }, { merge: true }),
  };
}

const suffixNumber = (pattern: RegExp) => (numero: string) => {
  const match = pattern.exec(numero);
  return match ? Number(match[1]) : null;
};

export const INVOICE_DRAFT_COUNTER: CounterSpec = {
  key: 'facturas',
  collection: 'facturas',
  parseExisting: suffixNumber(/^FAC-\d{8}-(\d+)$/),
};

export const CREDIT_NOTE_COUNTER: CounterSpec = {
  key: 'notasCredito',
  collection: 'notasCredito',
  parseExisting: suffixNumber(/^NC-\d{4}-(\d+)$/),
};

export const DEBIT_NOTE_COUNTER: CounterSpec = {
  key: 'notasDebito',
  collection: 'notasDebito',
  parseExisting: suffixNumber(/^ND-\d{4}-(\d+)$/),
};

export function formatDebitNoteNumber(value: number, year: string) {
  return `ND-${year}-${String(value).padStart(3, '0')}`;
}

export const WITHHOLDING_COUNTER: CounterSpec = {
  key: 'retenciones',
  collection: 'retenciones',
  parseExisting: suffixNumber(/^RET-\d{4}-(\d+)$/),
};

export function formatWithholdingNumber(value: number, year: string) {
  return `RET-${year}-${String(value).padStart(3, '0')}`;
}

export const DELIVERY_GUIDE_COUNTER: CounterSpec = {
  key: 'guiasRemision',
  collection: 'guiasRemision',
  parseExisting: suffixNumber(/^GR-\d{4}-(\d+)$/),
};

export function formatDeliveryGuideNumber(value: number, year: string) {
  return `GR-${year}-${String(value).padStart(3, '0')}`;
}

export const PURCHASE_SETTLEMENT_COUNTER: CounterSpec = {
  key: 'liquidacionesCompra',
  collection: 'liquidacionesCompra',
  parseExisting: suffixNumber(/^LC-\d{4}-(\d+)$/),
};

export function formatPurchaseSettlementNumber(value: number, year: string) {
  return `LC-${year}-${String(value).padStart(3, '0')}`;
}

export function formatInvoiceDraftNumber(value: number, fechaYYYYMMDD: string) {
  return `FAC-${fechaYYYYMMDD}-${String(value).padStart(4, '0')}`;
}

export function formatCreditNoteNumber(value: number, year: string) {
  return `NC-${year}-${String(value).padStart(3, '0')}`;
}
