/**
 * Estado tributario y contable de una factura.
 *
 * Desde la emisión electrónica completa, una factura electrónica tiene efecto
 * (asiento, cuenta por cobrar, declaración) solo cuando el SRI la AUTORIZA. Las facturas
 * de POS o físicas no pasan por el SRI y tienen efecto desde que se registran.
 */

type InvoiceLike = Record<string, any>;

export const isPosOrPhysical = (data: InvoiceLike) => {
  const tipo = String(data.tipo || '').toUpperCase();
  const origen = String(data.origen || '').toLowerCase();
  return String(data.estadoSRI || '').toUpperCase() === 'NO APLICA' || tipo === 'POS' || origen === 'pos' || origen === 'fisica';
};

/** ¿Se declara en el 104 y el ATS? Autorizada por el SRI, o de POS/física. */
export const invoiceHasTaxEffect = (data: InvoiceLike) =>
  // Las de apertura (H-08) ya se declararon en el sistema anterior.
  data.esApertura !== true &&
  (String(data.estadoSRI || '').toUpperCase() === 'AUTORIZADO' || isPosOrPhysical(data));

/**
 * ¿Existe la cuenta por cobrar? Cuando ya tiene asiento: autorizada, de POS, o un borrador
 * antiguo que se contabilizó al crearse (antes de este cambio).
 */
export const invoiceHasReceivable = (data: InvoiceLike) => Boolean(data.journalEntryId) || isPosOrPhysical(data);

const cents = (value: unknown) => Math.round((Number(value) || 0) * 100);

/**
 * Saldo que el cliente debe por la factura, en centavos:
 * total + notas de débito autorizadas − cobros − notas de crédito autorizadas.
 * Se puede pasar un cambio (otro cobro o nota) para calcular el saldo resultante.
 */
export const invoiceBalanceCents = (
  invoice: InvoiceLike,
  cambio: { cobros?: number; notasCredito?: number; notasDebito?: number } = {}
) =>
  Math.max(
    cents(invoice.total) +
      cents(invoice.notasDebitoTotal) +
      (cambio.notasDebito ?? 0) -
      cents(invoice.cobrosTotal) -
      // Cobros de ruta anteriores a la autorización del comprobante (Fase 1/4).
      cents(invoice.cobrosRuta) -
      (cambio.cobros ?? 0) -
      cents(invoice.notasCreditoTotal) -
      (cambio.notasCredito ?? 0),
    0
  );
