/**
 * Presentaciones de un producto (H-05): saco de 25 kg, caja de 12, funda. El Kardex cuenta siempre en la
 * unidad base; compras y ventas pueden usar una presentación. Cada línea guarda el factor con que se
 * registró, así que los documentos viejos no cambian aunque después se quite la presentación.
 * Sin Firestore: lo usan la API, las pantallas y las pruebas.
 */
export type Presentacion = { id: string; nombre: string; factor: number; precio: number; codigo_barras?: string };

const MAX_PRESENTACIONES = 20;
const clean = (value: unknown) => String(value ?? '').trim();
const plain = (value: unknown) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
const round6 = (n: number) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;

export function readPresentaciones(product: Record<string, any> | null | undefined): Presentacion[] {
  return (Array.isArray(product?.presentaciones) ? product!.presentaciones : [])
    .map((p: any) => ({ id: clean(p?.id), nombre: clean(p?.nombre), factor: Number(p?.factor), precio: Number(p?.precio) || 0, ...(clean(p?.codigo_barras) ? { codigo_barras: clean(p.codigo_barras) } : {}) }))
    .filter((p: Presentacion) => p.id && p.nombre && Number.isFinite(p.factor) && p.factor > 0);
}

/**
 * Valida la lista de la ficha contra la guardada. El contenido de una presentación existente no se edita:
 * se quita y se crea otra, para que nadie cambie sin querer lo que entra o sale del Kardex.
 */
export function reviewPresentaciones(
  raw: unknown,
  previas: Presentacion[],
  unidadBase: string,
  nuevoId: () => string
): { presentaciones: Presentacion[] } | { error: string } {
  const lista = Array.isArray(raw) ? raw : [];
  if (lista.length > MAX_PRESENTACIONES) return { error: `Un producto puede tener hasta ${MAX_PRESENTACIONES} presentaciones.` };
  const nombres = new Set([plain(unidadBase)]);
  const ids = new Set<string>();
  const presentaciones: Presentacion[] = [];
  for (const item of lista as any[]) {
    const nombre = clean(item?.nombre).slice(0, 40);
    const factor = round6(Number(item?.factor));
    const precio = Number(item?.precio);
    if (!nombre) return { error: 'Escribe el nombre de la presentación.' };
    if (nombres.has(plain(nombre))) return { error: `Ya existe la presentación «${nombre}».` };
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return { error: `«${nombre}»: escribe cuánto contiene, distinto de 1.` };
    if (!Number.isFinite(precio) || precio < 0) return { error: `«${nombre}»: el precio de venta no es válido.` };
    const previa = previas.find((p) => p.id === clean(item?.id));
    if (previa && previa.factor !== factor) {
      return { error: `«${previa.nombre}» contiene ${previa.factor}. Para cambiarlo, quítala y crea otra presentación.` };
    }
    const id = previa?.id ?? nuevoId();
    if (ids.has(id)) return { error: `La presentación «${nombre}» está repetida.` };
    ids.add(id);
    nombres.add(plain(nombre));
    // El código de barras lo valida la API con las reglas de lib/barcode.
    const codigo = clean(item?.codigo_barras);
    presentaciones.push({ id, nombre, factor, precio, ...(codigo ? { codigo_barras: codigo } : {}) });
  }
  return { presentaciones };
}

/** Datos que se guardan en la línea de un documento. Vacío = unidad base. */
export type LinePresentation = { presentacionId?: string; presentacion?: string; factor?: number };

/** Presentación pedida por el cliente, resuelta con la ficha del producto (nunca se confía en su factor). */
export function linePresentation(product: Record<string, any> | null | undefined, presentacionId: unknown): LinePresentation | null {
  const id = clean(presentacionId);
  if (!id) return {};
  const p = readPresentaciones(product).find((x) => x.id === id);
  return p ? { presentacionId: p.id, presentacion: p.nombre, factor: p.factor } : null;
}

export const lineFactor = (line: Record<string, any> | null | undefined) => {
  const f = Number(line?.factor);
  return Number.isFinite(f) && f > 0 ? f : 1;
};

/** Cantidad de la línea en la unidad base: la que entra o sale del Kardex. */
export const baseQuantity = (line: Record<string, any> | null | undefined) => round6((Number(line?.cantidad) || 0) * lineFactor(line));

/** «Arroz extra, saco de 25 kg»: lo que ve el cliente en la factura. */
export const presentationLabel = (nombre: string, presentacion?: string | null) =>
  presentacion ? `${nombre}, ${presentacion.charAt(0).toLowerCase()}${presentacion.slice(1)}` : nombre;

/**
 * Pone en las líneas de una devolución la presentación con que se vendió. Si la factura vendió el producto
 * de varias formas, la línea tiene que decir cuál.
 */
export function matchInvoicePresentation<T extends Record<string, any>>(
  lines: T[],
  invoiceItems: unknown
): { lines: (T & LinePresentation)[] } | { error: string } {
  const items = (Array.isArray(invoiceItems) ? invoiceItems : []) as Record<string, any>[];
  const out: (T & LinePresentation)[] = [];
  for (const line of lines) {
    const limpia = { ...line } as T & LinePresentation;
    delete limpia.factor;
    delete limpia.presentacion;
    delete limpia.presentacionId;
    const productoId = clean(line.productoId);
    const vendidas = productoId ? items.filter((i) => clean(i?.productoId) === productoId) : [];
    if (vendidas.length) {
      const formas = new Map(vendidas.map((i) => [`${clean(i.presentacionId)}|${lineFactor(i)}`, i]));
      const pedida = line.presentacionId === undefined || line.presentacionId === null ? null : clean(line.presentacionId);
      const candidatas = [...formas.values()].filter((i) => pedida === null || clean(i.presentacionId) === pedida);
      if (candidatas.length !== 1) return { error: `Indica en qué presentación se devuelve «${clean(line.descripcion) || productoId}».` };
      const v = candidatas[0];
      if (clean(v.presentacionId)) Object.assign(limpia, { presentacionId: clean(v.presentacionId), presentacion: clean(v.presentacion), factor: lineFactor(v) });
    }
    out.push(limpia);
  }
  return { lines: out };
}
