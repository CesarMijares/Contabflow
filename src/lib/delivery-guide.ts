import { HttpError } from '@/lib/http-error';

/**
 * Guía de remisión electrónica (código 06, esquema 1.1.0): respalda el traslado de
 * mercadería. No mueve contabilidad ni inventario (la venta ya lo hizo).
 */

export const MOTIVOS_TRASLADO: Record<string, string> = {
  venta: 'Venta',
  compra: 'Compra',
  transformacion: 'Transformación',
  consignacion: 'Consignación',
  traslado_establecimientos: 'Traslado entre establecimientos de la misma empresa',
  devolucion: 'Devolución',
  importacion: 'Importación',
  exportacion: 'Exportación',
  otros: 'Otros',
};

export type GuideItem = { codigo: string; descripcion: string; cantidad: number; productoId?: string | null; presentacionId?: string };

const clean = (value: unknown) => String(value ?? '').trim();

export function normalizeTransportista(raw: Record<string, any> | undefined) {
  const razonSocial = clean(raw?.razonSocial).slice(0, 300);
  const identificacion = clean(raw?.identificacion).replace(/\s/g, '').slice(0, 20);
  const placa = clean(raw?.placa).toUpperCase().replace(/\s/g, '').slice(0, 20);
  if (!razonSocial) throw new HttpError('Indica el nombre o razón social del transportista.', 400, 'GR_TRANSPORTISTA');
  if (!identificacion) throw new HttpError('Indica la identificación del transportista.', 400, 'GR_TRANSPORTISTA');
  if (/^\d+$/.test(identificacion) && ![10, 13].includes(identificacion.length)) {
    throw new HttpError('La identificación del transportista debe ser cédula (10 dígitos) o RUC (13).', 400, 'GR_TRANSPORTISTA');
  }
  if (!placa) throw new HttpError('Indica la placa del vehículo.', 400, 'GR_PLACA');
  const tipoIdentificacion = /^\d{13}$/.test(identificacion) ? '04' : /^\d{10}$/.test(identificacion) ? '05' : '06';
  return { razonSocial, identificacion, placa, tipoIdentificacion };
}

/** El esquema de la guía no tiene un campo para el acompañante: va en <infoAdicional>. */
export const ACOMPANANTE_CAMPO = 'Acompañante';

/** Persona que viaja con el transportista (opcional). Si se escribe un dato, se piden los dos. */
export function normalizeAcompanante(raw: Record<string, any> | null | undefined) {
  const nombre = clean(raw?.nombre).replace(/\s+/g, ' ').slice(0, 200);
  const identificacion = clean(raw?.identificacion).replace(/\s/g, '').toUpperCase();
  if (!nombre && !identificacion) return null;
  if (!nombre) throw new HttpError('Indica el nombre del acompañante.', 400, 'GR_ACOMPANANTE');
  if (!/^(\d{10}|(?=.*[A-Z])[A-Z0-9-]{5,20})$/.test(identificacion)) {
    throw new HttpError('La identificación del acompañante debe ser cédula (10 dígitos) o pasaporte.', 400, 'GR_ACOMPANANTE');
  }
  return { nombre, identificacion };
}

export function normalizeGuideItems(raw: unknown): GuideItem[] {
  const lista = Array.isArray(raw) ? raw : [];
  const items = lista
    .map((x: any, index) => {
      const descripcion = clean(x?.descripcion).slice(0, 300);
      const cantidad = Math.round((Number(x?.cantidad) || 0) * 100) / 100;
      if (!descripcion && !(cantidad > 0)) return null;
      if (!descripcion) throw new HttpError(`Producto ${index + 1}: falta la descripción.`, 400, 'GR_ITEM');
      if (!(cantidad > 0)) throw new HttpError(`Producto ${index + 1}: la cantidad debe ser mayor que 0.`, 400, 'GR_ITEM');
      return {
        codigo: clean(x?.codigo).slice(0, 25),
        descripcion,
        cantidad,
        productoId: clean(x?.productoId) || null,
        ...(clean(x?.presentacionId) ? { presentacionId: clean(x.presentacionId) } : {}),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (!items.length) throw new HttpError('Agrega al menos un producto a trasladar.', 400, 'GR_ITEM');
  return items;
}

/** Clave para comparar una línea de la guía con la de la factura. */
export const itemKey = (x: { productoId?: unknown; presentacionId?: unknown; codigo?: unknown; descripcion?: unknown }) =>
  // Sacos y kilos del mismo producto se cuentan por separado (H-05).
  (clean(x.productoId) && [clean(x.productoId), clean(x.presentacionId)].filter(Boolean).join('|')) || clean(x.codigo).toUpperCase() || clean(x.descripcion).toLowerCase();

/**
 * Lo trasladado con guías de una factura no puede superar lo facturado.
 * `yaTrasladado` suma las guías activas (no rechazadas) de esa factura.
 */
export function assertWithinInvoiceQuantities(
  factura: Record<string, any>,
  items: GuideItem[],
  yaTrasladado: Map<string, number>
) {
  const facturado = new Map<string, { cantidad: number; descripcion: string }>();
  for (const it of Array.isArray(factura.items) ? factura.items : []) {
    const key = itemKey(it);
    const previo = facturado.get(key);
    facturado.set(key, {
      cantidad: (previo?.cantidad ?? 0) + (Number(it.cantidad) || 0),
      descripcion: clean(it.descripcion || it.nombre),
    });
  }
  for (const item of items) {
    const key = itemKey(item);
    const linea = facturado.get(key);
    if (!linea) {
      throw new HttpError(`«${item.descripcion}» no está en la factura ${clean(factura.numero)}.`, 400, 'GR_ITEM_FACTURA');
    }
    const disponible = Math.round((linea.cantidad - (yaTrasladado.get(key) ?? 0)) * 100) / 100;
    if (item.cantidad > disponible + 1e-9) {
      throw new HttpError(
        `No puedes trasladar ${item.cantidad} de «${linea.descripcion}»: la factura tiene ${linea.cantidad} y quedan ${Math.max(disponible, 0)} sin guía.`,
        400,
        'GR_CANTIDAD'
      );
    }
  }
}

/** Valida y devuelve las fechas del transporte (AAAA-MM-DD). */
export function normalizeTransportDates(inicio: unknown, fin: unknown) {
  const fechaIni = clean(inicio);
  const fechaFin = clean(fin) || fechaIni;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaIni)) throw new HttpError('La fecha de inicio del transporte no es válida.', 400, 'GR_FECHA');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaFin)) throw new HttpError('La fecha de fin del transporte no es válida.', 400, 'GR_FECHA');
  if (fechaFin < fechaIni) throw new HttpError('La fecha de fin del transporte no puede ser anterior a la de inicio.', 400, 'GR_FECHA');
  return { fechaIni, fechaFin };
}
