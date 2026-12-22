import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { HttpError } from '@/lib/http-error';
import { creditNoteTotals } from '@/lib/sri';
import { baseQuantity } from '@/lib/presentations';

/**
 * Reglas de la nota de crédito electrónica (código 04) que modifica una factura.
 *
 * - Siempre modifica una factura AUTORIZADA por el SRI, del mismo cliente.
 * - Los totales se calculan en el servidor desde las líneas.
 * - La suma de las notas de crédito vigentes de una factura no puede superar su total.
 */

export const NC_MOTIVOS: Record<string, string> = {
  devolucion: 'Devolución',
  descuento: 'Descuento',
  anulacion: 'Anulación',
  error_facturacion: 'Corrección de error en la factura',
  otro: 'Otro',
};

/** Tarifas de IVA vigentes que acepta el SRI (tabla 17). */
export const IVA_TARIFAS_PERMITIDAS = [0, 5, 8, 12, 13, 14, 15];

/** Estados del SRI con los que la nota de crédito ya no cuenta contra el límite. */
const NC_ESTADOS_SIN_EFECTO = ['DEVUELTA', 'NO AUTORIZADO', 'RECHAZADA', 'ANULADA'];

export type CreditNoteLine = {
  /** Producto del inventario (solo si la línea viene de la factura). */
  productoId: string | null;
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  tarifaIva: number;
  /** Presentación con que se vendió (H-05); la pone el servidor desde la factura. */
  presentacionId?: string;
  presentacion?: string;
  factor?: number;
};

const clean = (value: unknown) => String(value ?? '').trim();
const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
};

export function normalizeCreditNoteLines(raw: unknown): CreditNoteLine[] {
  const items = Array.isArray(raw) ? raw : [];
  const lines = items
    .map((item: any, index: number) => {
      const linea = {
        productoId: clean(item?.productoId) || null,
        ...(item?.presentacionId === undefined || item?.presentacionId === null ? {} : { presentacionId: clean(item.presentacionId) }),
        codigo: clean(item?.codigo) || `ITEM-${index + 1}`,
        descripcion: clean(item?.descripcion),
        cantidad: num(item?.cantidad),
        precioUnitario: num(item?.precioUnitario),
        descuento: item?.descuento === undefined || item?.descuento === '' ? 0 : num(item?.descuento),
        tarifaIva: num(item?.tarifaIva ?? item?.iva),
      };
      if (!linea.descripcion && !(linea.cantidad > 0)) return null; // fila vacía
      const fila = `Línea ${index + 1}`;
      if (!linea.descripcion) throw new HttpError(`${fila}: falta la descripción.`, 400, 'NC_LINEA');
      if (!(linea.cantidad > 0)) throw new HttpError(`${fila}: la cantidad debe ser mayor que 0.`, 400, 'NC_LINEA');
      if (!(linea.precioUnitario >= 0)) throw new HttpError(`${fila}: el precio no es válido.`, 400, 'NC_LINEA');
      if (!(linea.descuento >= 0 && linea.descuento <= 100)) {
        throw new HttpError(`${fila}: el descuento debe estar entre 0 y 100 %.`, 400, 'NC_LINEA');
      }
      if (!IVA_TARIFAS_PERMITIDAS.includes(linea.tarifaIva)) {
        throw new HttpError(`${fila}: la tarifa de IVA ${item?.tarifaIva ?? item?.iva}% no es válida.`, 400, 'NC_LINEA');
      }
      return linea;
    })
    .filter((line): line is CreditNoteLine => line !== null);
  if (!lines.length) throw new HttpError('Agrega al menos una línea a la nota de crédito.', 400, 'NC_LINEA');
  return lines;
}

export function creditNoteMotivoSri(motivoKey: string, concepto: string) {
  const etiqueta = NC_MOTIVOS[motivoKey];
  if (!etiqueta) throw new HttpError('Elige el motivo de la nota de crédito.', 400, 'NC_MOTIVO');
  const detalle = clean(concepto);
  if (!detalle) throw new HttpError('Describe la razón de la nota de crédito.', 400, 'NC_MOTIVO');
  return `${etiqueta}: ${detalle}`.slice(0, 300);
}

export const SRI_NUMERO = /^\d{3}-\d{3}-\d{9}$/;

/** Motivos en los que la mercadería regresa al inventario. */
export const NC_MOTIVOS_CON_DEVOLUCION = ['devolucion', 'anulacion'];

/**
 * En una devolución, cada producto no puede devolverse en más cantidad de la que se
 * vendió en la factura, descontando lo que ya devolvieron otras notas vigentes.
 */
export async function assertReturnQuantities(
  tx: Transaction,
  companyRef: DocumentReference,
  factura: Record<string, any>,
  facturaId: string,
  lines: CreditNoteLine[],
  exceptNotaId?: string
) {
  const vendido = new Map<string, { cantidad: number; nombre: string }>();
  for (const item of Array.isArray(factura.items) ? factura.items : []) {
    const id = clean(item?.productoId);
    if (!id) continue;
    const actual = vendido.get(id) ?? { cantidad: 0, nombre: clean(item?.descripcion) || id };
    actual.cantidad += baseQuantity(item);
    vendido.set(id, actual);
  }
  const otras = await tx.get(companyRef.collection('notasCredito').where('facturaId', '==', facturaId));
  const devuelto = new Map<string, number>();
  for (const doc of otras.docs) {
    if (doc.id === exceptNotaId) continue;
    const data = doc.data();
    if (!data.devuelveInventario) continue;
    if (NC_ESTADOS_SIN_EFECTO.includes(String(data.estadoSRI || '').toUpperCase())) continue;
    for (const item of Array.isArray(data.items) ? data.items : []) {
      const id = clean(item?.productoId);
      if (id) devuelto.set(id, (devuelto.get(id) ?? 0) + baseQuantity(item));
    }
  }
  const pedido = new Map<string, number>();
  for (const line of lines) {
    if (!line.productoId) continue;
    if (!vendido.has(line.productoId)) {
      throw new HttpError(`El producto de la línea "${line.descripcion}" no está en la factura.`, 400, 'NC_PRODUCTO');
    }
    pedido.set(line.productoId, (pedido.get(line.productoId) ?? 0) + baseQuantity(line));
  }
  for (const [id, cantidad] of pedido) {
    const { cantidad: vendida, nombre } = vendido.get(id)!;
    const disponible = vendida - (devuelto.get(id) ?? 0);
    if (cantidad > disponible + 1e-6) {
      throw new HttpError(
        `No puedes devolver ${cantidad} de "${nombre}": en la factura quedan ${Math.max(disponible, 0)} por devolver.`,
        400,
        'NC_DEVOLUCION_EXCEDE'
      );
    }
  }
}

/** Revisa que la factura pueda ser modificada por una nota de crédito. */
export function assertInvoiceCreditable(factura: Record<string, any> | undefined) {
  if (!factura) throw new HttpError('La factura no existe.', 404, 'NC_FACTURA');
  if (String(factura.estadoSRI || '').toUpperCase() !== 'AUTORIZADO' || !SRI_NUMERO.test(clean(factura.numero))) {
    throw new HttpError(
      'Solo se puede emitir una nota de crédito sobre una factura AUTORIZADA por el SRI.',
      400,
      'NC_FACTURA_NO_AUTORIZADA'
    );
  }
}

/**
 * Total ya acreditado a una factura por otras notas de crédito que siguen vigentes
 * (borradores, pendientes y autorizadas). Se lee dentro de la transacción.
 */
export async function creditedCents(
  tx: Transaction,
  companyRef: DocumentReference,
  facturaId: string,
  exceptNotaId?: string
) {
  const otras = await tx.get(companyRef.collection('notasCredito').where('facturaId', '==', facturaId));
  return otras.docs
    .filter((doc) => doc.id !== exceptNotaId)
    .filter((doc) => !NC_ESTADOS_SIN_EFECTO.includes(String(doc.data().estadoSRI || '').toUpperCase()))
    .reduce((sum, doc) => sum + Math.round((Number(doc.data().total) || 0) * 100), 0);
}

export function assertWithinInvoiceTotal(facturaTotal: unknown, acreditadoCents: number, notaTotal: number) {
  const disponible = Math.round((Number(facturaTotal) || 0) * 100) - acreditadoCents;
  if (Math.round(notaTotal * 100) > disponible) {
    throw new HttpError(
      `La nota de crédito (USD ${notaTotal.toFixed(2)}) supera lo que queda por acreditar de la factura (USD ${(Math.max(disponible, 0) / 100).toFixed(2)}).`,
      400,
      'NC_SUPERA_FACTURA'
    );
  }
}

export { creditNoteTotals };
