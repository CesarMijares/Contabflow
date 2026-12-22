/**
 * Punto de venta con factura electrónica (H-26) y límite de consumidor final (H-28). Sin Firestore:
 * lo usan la API, la pantalla y las pruebas.
 */
export type AmbienteSri = 'pruebas' | 'produccion';

export const CONSUMIDOR_FINAL = '9999999999999';

/**
 * Reglamento de comprobantes de venta, art. 19 (Decreto 586, RO 186 del 10-nov-2022): la leyenda
 * «CONSUMIDOR FINAL» solo se usa si la transacción no supera este valor en dólares.
 */
export const CONSUMIDOR_FINAL_MAXIMO = 50;

export function finalConsumerProblem(identificacion: unknown, total: unknown): string | null {
  if (String(identificacion ?? '').trim() !== CONSUMIDOR_FINAL) return null;
  if (Math.round((Number(total) || 0) * 100) <= CONSUMIDOR_FINAL_MAXIMO * 100) return null;
  return `Esta venta supera los $${CONSUMIDOR_FINAL_MAXIMO}: el SRI exige identificar al cliente. Elige uno con cédula o RUC.`;
}

const tres = (v: unknown, def: string) => (/^\d{3}$/.test(String(v ?? '').trim()) ? String(v).trim() : def);
export const ambienteOf = (firma: Record<string, any> | null | undefined): AmbienteSri => (firma?.ambiente === 'produccion' ? 'produccion' : 'pruebas');

export type Serie = { propia: boolean; establecimiento: string; punto: string; clave: string; ultimo: number };

/**
 * Serie con la que emite el Punto de venta. Sin punto de emisión propio, comparte el de Facturas y su
 * numeración. Con uno propio, lleva su cuenta aparte por serie y ambiente en `secuenciales_punto`.
 */
export function posSerie(firma: Record<string, any>, pos: Record<string, any> | null | undefined): Serie {
  const establecimiento = tres(firma.codigo_establecimiento, '001');
  const principal = tres(firma.punto_emision, '001');
  const punto = tres(pos?.punto_emision, principal);
  const clave = `${establecimiento}-${punto}`;
  const propia = punto !== principal;
  const ultimo = propia ? Number(pos?.secuenciales_punto?.[clave]?.[ambienteOf(firma)] ?? 0) : Number(firma.secuencial_actual ?? 0);
  return { propia, establecimiento, punto, clave, ultimo: ultimo || 0 };
}

export const documentNumberOf = (serie: Pick<Serie, 'clave'>, secuencial: number) => `${serie.clave}-${String(secuencial).padStart(9, '0')}`;

/** Totales con el mismo redondeo que la factura: base e IVA de cada línea a dos decimales. */
export function saleTotals(items: Array<{ cantidad: number; precioUnitario: number; ivaPorcentaje: number }>) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const base = items.map((i) => r2(i.cantidad * i.precioUnitario));
  const subtotal = r2(base.reduce((s, b) => s + b, 0));
  const iva = r2(items.reduce((s, i, k) => s + r2(base[k] * (i.ivaPorcentaje / 100)), 0));
  return { subtotal, iva, total: r2(subtotal + iva) };
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type TicketData = {
  empresa: string;
  ruc: string;
  numero: string;
  fecha: string;
  cliente: string;
  identificacion: string;
  claveAcceso: string;
  pago: string;
  items: Array<{ nombre: string; cantidad: number; total: number }>;
  subtotal: number;
  iva: number;
  total: number;
  recibido?: number;
};

/** Ticket de 80 mm para imprimir. No reemplaza al RIDE: lleva la clave de acceso para consultarlo. */
export function ticketHtml(t: TicketData) {
  const m = (n: number) => (Number(n) || 0).toFixed(2).replace('.', ',');
  const fila = (a: string, b: string, fuerte = false) => `<tr${fuerte ? ' class="f"' : ''}><td>${a}</td><td class="r">${b}</td></tr>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Ticket ${esc(t.numero)}</title><style>@page{size:80mm auto;margin:4mm}body{font:12px/1.4 sans-serif;width:72mm;margin:0 auto;color:#000}h1{font-size:14px;margin:0;text-align:center}p{margin:2px 0;text-align:center}table{width:100%;border-collapse:collapse;margin:6px 0;border-top:1px dashed #000}td{padding:2px 0;vertical-align:top}.r{text-align:right;white-space:nowrap}.f td{font-weight:bold;font-size:14px}.k{word-break:break-all;font-size:10px}</style></head><body>
<h1>${esc(t.empresa)}</h1><p>RUC ${esc(t.ruc)}</p><p>Factura electrónica ${esc(t.numero)}</p><p>${esc(t.fecha)}</p><p>${esc(t.cliente)} · ${esc(t.identificacion)}</p>
<table>${t.items.map((i) => fila(`${esc(String(i.cantidad).replace('.', ','))} × ${esc(i.nombre)}`, m(i.total))).join('')}</table>
<table>${fila('Subtotal', m(t.subtotal))}${fila('IVA', m(t.iva))}${fila('Total USD', m(t.total), true)}${fila('Pago', esc(t.pago))}${t.recibido ? fila('Recibido', m(t.recibido)) + fila('Vuelto', m(t.recibido - t.total)) : ''}</table>
<p>Clave de acceso</p><p class="k">${esc(t.claveAcceso)}</p><p>Consulta tu factura en sri.gob.ec</p></body></html>`;
}
