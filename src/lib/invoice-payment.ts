/**
 * Forma de pago de la factura (tabla 24 de la ficha técnica del SRI).
 *
 * - Condición: contado (se cobra al emitir) o crédito (plazo en días; queda por cobrar).
 * - Medio: cómo paga el cliente. Cada medio tiene su código SRI.
 * El SRI autoriza ventas a crédito: el bloque <pago> lleva <plazo> y <unidadTiempo>.
 */

export type CondicionPago = 'contado' | 'credito';
export type MedioPago = 'efectivo' | 'tarjeta_debito' | 'tarjeta_credito' | 'transferencia' | 'cheque';

export const MEDIOS_PAGO: Record<MedioPago, { label: string; codigoSri: string; cuenta: 'caja' | 'banco' }> = {
  efectivo: { label: 'Efectivo', codigoSri: '01', cuenta: 'caja' },
  tarjeta_debito: { label: 'Tarjeta de débito', codigoSri: '16', cuenta: 'banco' },
  tarjeta_credito: { label: 'Tarjeta de crédito', codigoSri: '19', cuenta: 'banco' },
  transferencia: { label: 'Transferencia', codigoSri: '20', cuenta: 'banco' },
  cheque: { label: 'Cheque', codigoSri: '20', cuenta: 'banco' },
};

export type InvoicePayment = {
  condicion: CondicionPago;
  medio: MedioPago;
  /** Solo crédito: días para pagar (1 a 365). */
  plazoDias: number | null;
};

const MAX_PLAZO_DIAS = 365;

export class PaymentError extends Error {
  status = 400;
}

/**
 * Lee la forma de pago enviada por la pantalla. Acepta los textos antiguos
 * ("SIN UTILIZACION DEL SISTEMA FINANCIERO", "credito"...) para no romper datos previos.
 */
export function normalizeInvoicePayment(body: Record<string, any>): InvoicePayment {
  const legacy = String(body.formaPago || '').trim().toLowerCase();
  const condicionRaw = String(body.condicionPago || '').trim().toLowerCase();
  const medioRaw = String(body.medioPago || '').trim().toLowerCase() as MedioPago;

  let condicion: CondicionPago = condicionRaw === 'credito' ? 'credito' : 'contado';
  let medio: MedioPago = medioRaw in MEDIOS_PAGO ? medioRaw : 'transferencia';

  if (!condicionRaw && legacy) {
    if (legacy === 'credito' || legacy.includes('credito a')) condicion = 'credito';
    if (legacy.startsWith('sin utilizacion') || legacy === 'efectivo') medio = 'efectivo';
    else if (legacy.includes('tarjeta de debito')) medio = 'tarjeta_debito';
    else if (legacy.includes('tarjeta de credito')) medio = 'tarjeta_credito';
    else if (legacy === 'cheque') medio = 'cheque';
  }

  let plazoDias: number | null = null;
  if (condicion === 'credito') {
    plazoDias = Number(body.plazoDias ?? 30);
    if (!Number.isInteger(plazoDias) || plazoDias < 1 || plazoDias > MAX_PLAZO_DIAS) {
      throw new PaymentError(`El plazo del crédito debe ser un número entero de días entre 1 y ${MAX_PLAZO_DIAS}.`);
    }
  }
  return { condicion, medio, plazoDias };
}

/** Texto legible: "Contado · Efectivo" o "Crédito 30 días · Transferencia". */
export function paymentLabel(pago: InvoicePayment) {
  const medio = MEDIOS_PAGO[pago.medio]?.label ?? pago.medio;
  return pago.condicion === 'credito' ? `Crédito ${pago.plazoDias} días · ${medio}` : `Contado · ${medio}`;
}

/** Bloque <pago> del XML: código del medio y, si es crédito, el plazo. */
export function sriPayment(pago: InvoicePayment | null | undefined, legacyFormaPago?: string) {
  if (!pago) return { formaPago: legacyCodigo(legacyFormaPago), plazo: null, unidadTiempo: null };
  return {
    formaPago: MEDIOS_PAGO[pago.medio]?.codigoSri ?? '20',
    plazo: pago.condicion === 'credito' ? pago.plazoDias : null,
    unidadTiempo: pago.condicion === 'credito' ? 'dias' : null,
  };
}

function legacyCodigo(formaPago?: string) {
  const value = String(formaPago || '').trim().toUpperCase();
  if (/^\d{2}$/.test(value)) return value;
  if (value.startsWith('SIN UTILIZACION') || value === 'EFECTIVO') return '01';
  if (value.includes('TARJETA DE CREDITO')) return '19';
  if (value.includes('TARJETA DE DEBITO')) return '16';
  return '20';
}

/** Fecha de vencimiento (AAAA-MM-DD) para una venta a crédito. */
export function dueDate(fechaEmision: string, pago: InvoicePayment) {
  if (pago.condicion !== 'credito' || !pago.plazoDias) return fechaEmision;
  const base = new Date(`${fechaEmision.slice(0, 10)}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + pago.plazoDias);
  return base.toISOString().slice(0, 10);
}

/** Método de cobro para Cuentas por cobrar: efectivo va a Caja, el resto a Bancos. */
export const collectionMethod = (medio: MedioPago) => (MEDIOS_PAGO[medio]?.cuenta === 'caja' ? 'efectivo' : medio);
