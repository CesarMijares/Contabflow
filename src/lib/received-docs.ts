/**
 * Comprobantes electrónicos recibidos (ítem 45, prototipo p45). Cálculo puro, sin Firestore.
 *
 * - Las claves de acceso se toman de cualquier texto (reporte .txt de SRI en línea, CSV o XML):
 *   49 dígitos con dígito verificador módulo 11. No dependemos de las columnas del reporte.
 * - El XML autorizado de una factura (código 01) se convierte en los datos de una compra.
 */
import { XMLParser } from 'fast-xml-parser';

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const clean = (v: unknown) => String(v ?? '').trim();

/** Dígito verificador módulo 11 de la clave de acceso (pesos 2 a 7 desde la derecha). */
export function accessKeyCheckDigit(first48: string) {
  let sum = 0;
  let w = 2;
  for (let i = first48.length - 1; i >= 0; i--) {
    sum += Number(first48[i]) * w;
    w = w === 7 ? 2 : w + 1;
  }
  const dv = 11 - (sum % 11);
  return dv === 11 ? 0 : dv === 10 ? 1 : dv;
}

export const validAccessKey = (k: string) => /^\d{49}$/.test(k) && accessKeyCheckDigit(k.slice(0, 48)) === Number(k[48]);

/** Claves de acceso válidas y únicas dentro de un texto. */
export function extractAccessKeys(text: string): string[] {
  const out = new Set<string>();
  for (const m of String(text ?? '').matchAll(/(?<!\d)\d{49}(?!\d)/g)) if (validAccessKey(m[0])) out.add(m[0]);
  return [...out];
}

export const TIPOS: Record<string, string> = {
  '01': 'Factura',
  '03': 'Liquidación de compra',
  '04': 'Nota de crédito',
  '05': 'Nota de débito',
  '06': 'Guía de remisión',
  '07': 'Comprobante de retención',
};

export function decodeAccessKey(k: string) {
  return {
    fechaEmision: `${k.slice(4, 8)}-${k.slice(2, 4)}-${k.slice(0, 2)}`,
    tipo: k.slice(8, 10),
    tipoNombre: TIPOS[k.slice(8, 10)] ?? `Tipo ${k.slice(8, 10)}`,
    rucEmisor: k.slice(10, 23),
    ambiente: k[23] === '2' ? ('produccion' as const) : ('pruebas' as const),
    numero: `${k.slice(24, 27)}-${k.slice(27, 30)}-${k.slice(30, 39)}`,
  };
}

/** Tarifa de IVA por código de porcentaje del SRI (tabla 17), si el XML no trae <tarifa>. */
const TARIFA_POR_CODIGO: Record<string, number> = { '0': 0, '2': 12, '3': 14, '4': 15, '5': 5, '6': 0, '7': 0, '8': 8, '10': 13 };

export type ReceivedLine = {
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  subtotal: number;
  tarifaIva: number;
};

export type ReceivedInvoice = {
  claveAcceso: string;
  tipo: string;
  rucEmisor: string;
  razonSocial: string;
  nombreComercial: string;
  email: string;
  direccion: string;
  numero: string;
  fechaEmision: string;
  identificacionComprador: string;
  razonSocialComprador: string;
  subtotal: number;
  descuento: number;
  iva: number;
  otros: number;
  total: number;
  lines: ReceivedLine[];
  cuadra: boolean;
  motivoRevision: string | null;
  numeroAutorizacion: string;
  fechaAutorizacion: string;
};

const asArray = <T>(v: T | T[] | undefined | null): T[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);

/** Separa el comprobante de un XML autorizado (<autorizacion><comprobante>…) o lo toma tal cual. */
export function unwrapAuthorized(xml: string) {
  const text = String(xml ?? '');
  const comp = text.match(/<comprobante>([\s\S]*?)<\/comprobante>/i)?.[1]?.trim();
  const tag = (t: string) => text.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, 'i'))?.[1]?.trim() ?? '';
  if (!comp) return { comprobante: text, estado: '', numeroAutorizacion: '', fechaAutorizacion: '' };
  const inner = comp.startsWith('<![CDATA[')
    ? comp.slice(9, comp.lastIndexOf(']]>'))
    : comp.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
  return { comprobante: inner, estado: tag('estado'), numeroAutorizacion: tag('numeroAutorizacion'), fechaAutorizacion: tag('fechaAutorizacion') };
}

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

const isoDate = (s: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(clean(s));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : clean(s);
};

/** Datos de una factura (01) desde su XML autorizado o sin envolver. */
export function parseInvoiceXml(xml: string): ReceivedInvoice | { error: string } {
  const { comprobante, estado, numeroAutorizacion, fechaAutorizacion } = unwrapAuthorized(xml);
  if (estado && estado.toUpperCase() !== 'AUTORIZADO') return { error: `El comprobante no está autorizado (${estado}).` };
  let doc: any;
  try {
    doc = parser.parse(comprobante);
  } catch {
    return { error: 'El XML no se pudo leer.' };
  }
  const f = doc?.factura;
  if (!f) return { error: 'El XML no es una factura.' };
  const it = f.infoTributaria ?? {};
  const inf = f.infoFactura ?? {};
  const clave = clean(it.claveAcceso);
  if (!validAccessKey(clave)) return { error: 'La clave de acceso del XML no es válida.' };

  const lines: ReceivedLine[] = asArray(f.detalles?.detalle).map((d: any) => {
    const ivaImp = asArray(d?.impuestos?.impuesto).find((x: any) => clean(x?.codigo) === '2');
    const tarifa = ivaImp ? (clean(ivaImp.tarifa) ? num(ivaImp.tarifa) : TARIFA_POR_CODIGO[clean(ivaImp.codigoPorcentaje)] ?? 0) : 0;
    return {
      codigo: clean(d?.codigoPrincipal ?? d?.codigoInterno),
      descripcion: clean(d?.descripcion).slice(0, 200),
      cantidad: num(d?.cantidad),
      precioUnitario: num(d?.precioUnitario),
      descuento: num(d?.descuento),
      subtotal: round2(num(d?.precioTotalSinImpuesto)),
      tarifaIva: tarifa,
    };
  });

  const impuestos = asArray(inf?.totalConImpuestos?.totalImpuesto);
  const iva = round2(impuestos.filter((x: any) => clean(x?.codigo) === '2').reduce((s: number, x: any) => s + num(x?.valor), 0));
  const otrosImpuestos = round2(impuestos.filter((x: any) => clean(x?.codigo) !== '2').reduce((s: number, x: any) => s + num(x?.valor), 0));
  const subtotal = round2(num(inf.totalSinImpuestos));
  const total = round2(num(inf.importeTotal));
  const propina = round2(num(inf.propina));
  const otros = round2(otrosImpuestos + propina);
  const sumaLineas = round2(lines.reduce((s, l) => s + l.subtotal, 0));
  // IVA como lo calcula una compra de ContabFlow: base de cada línea por su tarifa.
  const ivaLineas = round2(lines.reduce((s, l) => s + (l.subtotal * l.tarifaIva) / 100, 0));
  let motivo: string | null = null;
  if (!lines.length) motivo = 'La factura no trae detalle de líneas.';
  else if (Math.abs(sumaLineas - subtotal) > 0.01) motivo = `Las líneas suman ${sumaLineas.toFixed(2)} y el subtotal es ${subtotal.toFixed(2)}.`;
  else if (otros > 0) motivo = `El total incluye ICE, propina u otros cargos (${otros.toFixed(2)}).`;
  else if (Math.abs(subtotal + iva - total) > 0.01) motivo = `Subtotal + IVA (${(subtotal + iva).toFixed(2)}) no es igual al total (${total.toFixed(2)}).`;
  else if (Math.abs(ivaLineas - iva) > 0.01) motivo = `El IVA por línea (${ivaLineas.toFixed(2)}) difiere del IVA de la factura (${iva.toFixed(2)}).`;

  const adicional = asArray(f.infoAdicional?.campoAdicional);
  const email = adicional.map((c: any) => clean(typeof c === 'object' ? c?.['#text'] : c)).find((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) ?? '';
  return {
    claveAcceso: clave,
    tipo: clean(it.codDoc) || '01',
    rucEmisor: clean(it.ruc),
    razonSocial: clean(it.razonSocial).slice(0, 160),
    nombreComercial: clean(it.nombreComercial).slice(0, 160),
    email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '',
    direccion: clean(it.dirMatriz).slice(0, 200),
    numero: `${clean(it.estab)}-${clean(it.ptoEmi)}-${clean(it.secuencial)}`,
    fechaEmision: isoDate(inf.fechaEmision),
    identificacionComprador: clean(inf.identificacionComprador),
    razonSocialComprador: clean(inf.razonSocialComprador),
    subtotal,
    descuento: round2(num(inf.totalDescuento)),
    iva,
    otros,
    total,
    lines,
    cuadra: motivo === null,
    motivoRevision: motivo,
    numeroAutorizacion,
    fechaAutorizacion,
  };
}

/** Mismo comprador: el RUC de la empresa o su cédula (los 10 primeros dígitos de un RUC de persona natural). */
export function isForCompany(identificacion: string, rucEmpresa: string) {
  const id = clean(identificacion);
  const ruc = clean(rucEmpresa);
  if (!id || !ruc) return false;
  return id === ruc || (ruc.length === 13 && ruc.endsWith('001') && id === ruc.slice(0, 10));
}

export const normalizeNumero = (n: string) => clean(n).replace(/\s/g, '');

/** Líneas de la compra a partir de la factura (precio = base de la línea ÷ cantidad, sin redondear). */
export function purchaseLines(inv: ReceivedInvoice) {
  return inv.lines.map((l) => ({
    codigo: l.codigo,
    nombre: l.descripcion || l.codigo || 'Concepto',
    cantidad: l.cantidad > 0 ? l.cantidad : 1,
    precioCompra: l.cantidad > 0 ? l.subtotal / l.cantidad : l.subtotal,
    ivaPorcentaje: l.tarifaIva,
  }));
}

/** Producto sugerido para una línea: mismo código, o nombre igual (normalizado). */
export function suggestProduct(line: { codigo: string; descripcion: string }, productos: Array<{ id: string; codigo: string; nombre: string }>) {
  const norm = (s: string) => clean(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');
  const byCode = line.codigo ? productos.find((p) => norm(p.codigo) === norm(line.codigo)) : undefined;
  if (byCode) return { productId: byCode.id, por: 'codigo' as const };
  const byName = productos.find((p) => norm(p.nombre) === norm(line.descripcion));
  if (byName) return { productId: byName.id, por: 'nombre' as const };
  return { productId: null, por: null };
}
