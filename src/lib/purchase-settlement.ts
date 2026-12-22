import { presentationLabel } from '@/lib/presentations';
import { HttpError } from '@/lib/http-error';
import { purchaseSettlementTotals } from '@/lib/sri';
import { OPENING_DOC_BLOCKED, isOpeningDocument } from '@/lib/opening-documents';

/**
 * Liquidación de compra de bienes y prestación de servicios (código 03, esquema 1.1.0).
 * La emite el comprador cuando el vendedor no puede entregar factura (persona natural sin
 * RUC o no obligada a facturar). Formaliza una compra ya registrada en Compras: no repite
 * el inventario ni el asiento. Al autorizarse, la compra toma el número del SRI y pasa a
 * tipo de comprobante 03 (para la retención y el ATS).
 */

export const TIPO_COMPROBANTE_LIQUIDACION = '03 - Liquidacion de compra';

const clean = (value: unknown) => String(value ?? '').trim();
const cents = (value: unknown) => Math.round((Number(value) || 0) * 100);

/** Líneas de la liquidación a partir de las de la compra. */
export function settlementItemsFromPurchase(compra: Record<string, any>) {
  const items = (Array.isArray(compra.items) ? compra.items : [])
    .filter((it: any) => Number(it.cantidad) > 0)
    .map((it: any) => ({
      codigo: clean(it.codigo),
      descripcion: presentationLabel(clean(it.nombre || it.descripcion), clean(it.presentacion)),
      cantidad: Number(it.cantidad),
      precioUnitario: Number(it.precioCompra) || 0,
      descuento: 0,
      tarifaIva: Number(it.ivaPorcentaje) || 0,
    }));
  if (!items.length) throw new HttpError('La compra no tiene productos para liquidar.', 400, 'LC_SIN_ITEMS');
  return items;
}

/** Código SRI de forma de pago desde la forma de pago de la compra. */
export function settlementPaymentCode(formaPago: unknown) {
  const f = clean(formaPago).toLowerCase();
  if (f === 'efectivo' || f === 'contado') return '01';
  if (f.includes('tarjeta') && f.includes('debito')) return '16';
  if (f.includes('tarjeta')) return '19';
  return '20';
}

/**
 * Comprueba que la compra pueda formalizarse con una liquidación y que el total calculado
 * con el redondeo del SRI coincida con el registrado en la compra.
 */
export function assertPurchaseSettleable(compra: Record<string, any> | undefined, liquidacionId?: string) {
  if (!compra) throw new HttpError('Compra no encontrada.', 404, 'LC_COMPRA');
  if (isOpeningDocument(compra)) throw new HttpError(OPENING_DOC_BLOCKED, 400, 'APERTURA_BLOQUEADA');
  if (clean(compra.estado).toLowerCase().includes('anulad')) {
    throw new HttpError('No se puede liquidar una compra anulada.', 400, 'LC_ANULADA');
  }
  if (compra.liquidacionId) {
    throw new HttpError(`Esta compra ya tiene la liquidación ${compra.liquidacionNumero || ''} autorizada.`, 409, 'LC_YA_LIQUIDADA');
  }
  if (compra.liquidacionEnCursoId && compra.liquidacionEnCursoId !== liquidacionId) {
    throw new HttpError('Ya hay otra liquidación en proceso en el SRI para esta compra.', 409, 'LC_EN_CURSO');
  }
  if (compra.autorizacionProveedor || compra.retencionId) {
    throw new HttpError(
      'Esta compra ya está respaldada por una factura del proveedor (tiene su autorización o una retención). La liquidación es solo para vendedores que no pueden facturar.',
      400,
      'LC_TIENE_FACTURA'
    );
  }
  const items = settlementItemsFromPurchase(compra);
  const totales = purchaseSettlementTotals(items);
  if (cents(totales.total) !== cents(compra.total)) {
    throw new HttpError(
      `Con el redondeo del SRI por línea, la liquidación suma ${totales.total.toFixed(2)} y la compra ${Number(compra.total).toFixed(2)}. Ajusta los precios de la compra para que coincidan.`,
      400,
      'LC_DIFERENCIA'
    );
  }
  return { items, totales };
}

/** Identificación del proveedor: cédula (10), RUC (13) o pasaporte. */
export function normalizeSupplierId(value: unknown) {
  const id = clean(value).replace(/\s/g, '');
  if (!id) throw new HttpError('El proveedor necesita cédula, RUC o pasaporte.', 400, 'LC_PROVEEDOR');
  if (/^\d+$/.test(id) && ![10, 13].includes(id.length)) {
    throw new HttpError('La cédula del proveedor debe tener 10 dígitos (o 13 si es RUC).', 400, 'LC_PROVEEDOR');
  }
  if (id.length > 20) throw new HttpError('La identificación del proveedor es demasiado larga.', 400, 'LC_PROVEEDOR');
  return id;
}
