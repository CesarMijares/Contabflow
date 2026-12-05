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
  String(data.estadoSRI || '').toUpperCase() === 'AUTORIZADO' || isPosOrPhysical(data);

/**
 * ¿Existe la cuenta por cobrar? Cuando ya tiene asiento: autorizada, de POS, o un borrador
 * antiguo que se contabilizó al crearse (antes de este cambio).
 */
export const invoiceHasReceivable = (data: InvoiceLike) => Boolean(data.journalEntryId) || isPosOrPhysical(data);
