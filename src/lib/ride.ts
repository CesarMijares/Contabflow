import { XMLParser } from 'fast-xml-parser';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import { ACOMPANANTE_CAMPO } from '@/lib/delivery-guide';
import { code128Widths } from '@/lib/code128';

/**
 * RIDE (Representación Impresa del Documento Electrónico) de una factura,
 * generado SOLO a partir del XML autorizado: lo impreso coincide con lo que el SRI autorizó.
 */

type Dict = Record<string, unknown>;

export type RideTipo = 'factura' | 'notaCredito' | 'notaDebito' | 'retencion' | 'guiaRemision' | 'liquidacionCompra';

export type RideFactura = {
  /** Tipo de comprobante (por omisión, factura). */
  tipo: RideTipo;
  /** Solo nota de crédito: comprobante que se modifica y razón. */
  docModificado?: { tipo: string; numero: string; fechaEmision: string };
  motivo?: string;
  razonSocial: string;
  nombreComercial: string;
  ruc: string;
  dirMatriz: string;
  dirEstablecimiento: string;
  obligadoContabilidad: string;
  contribuyenteEspecial: string;
  contribuyenteRimpe: string;
  /** N.º de resolución de agente de retención, o vacío. */
  agenteRetencion: string;
  numero: string;
  claveAcceso: string;
  ambiente: string;
  fechaEmision: string;
  comprador: { razonSocial: string; identificacion: string; direccion: string };
  detalles: { codigo: string; cantidad: string; descripcion: string; precioUnitario: string; descuento: string; total: string }[];
  totales: { codigoPorcentaje: string; tarifa: string; baseImponible: string; valor: string }[];
  totalSinImpuestos: string;
  totalDescuento: string;
  propina: string;
  importeTotal: string;
  pagos: { formaPago: string; total: string; plazo?: string; unidadTiempo?: string }[];
  adicionales: { nombre: string; valor: string }[];
  autorizacion: { numero: string; fecha: string; estado: string };
  /** Solo retención: período fiscal (MM/AAAA) y líneas retenidas con su comprobante sustento. */
  periodoFiscal?: string;
  retenciones?: {
    comprobante: string;
    numero: string;
    fechaEmision: string;
    impuesto: string;
    codigo: string;
    baseImponible: string;
    porcentaje: string;
    valorRetenido: string;
  }[];
  /** Solo guía de remisión: datos del traslado y destinatarios con sus productos. */
  guia?: {
    dirPartida: string;
    transportista: { razonSocial: string; identificacion: string; placa: string };
    /** Nombre e identificación, o vacío si viaja solo. */
    acompanante: string;
    fechaIni: string;
    fechaFin: string;
    destinatarios: {
      razonSocial: string;
      identificacion: string;
      direccion: string;
      motivo: string;
      ruta: string;
      codEstabDestino: string;
      sustento: { numero: string; fechaEmision: string; autorizacion: string } | null;
      detalles: { codigo: string; descripcion: string; cantidad: string }[];
    }[];
  };
};

/** Guía de remisión 1.1.0: traslado, transportista y destinatarios. */
function parseGuia(gr: Dict, autorizacion: Dict): RideFactura {
  const it = (gr.infoTributaria ?? {}) as Dict;
  const inf = (gr.infoGuiaRemision ?? {}) as Dict;
  const destinatarios = asArray(((gr.destinatarios ?? {}) as Dict).destinatario as Dict | Dict[]).map((d) => ({
    razonSocial: str(d.razonSocialDestinatario),
    identificacion: str(d.identificacionDestinatario),
    direccion: str(d.dirDestinatario),
    motivo: str(d.motivoTraslado),
    ruta: str(d.ruta),
    codEstabDestino: str(d.codEstabDestino),
    sustento: str(d.numDocSustento)
      ? { numero: str(d.numDocSustento), fechaEmision: str(d.fechaEmisionDocSustento), autorizacion: str(d.numAutDocSustento) }
      : null,
    detalles: asArray(((d.detalles ?? {}) as Dict).detalle as Dict | Dict[]).map((x) => ({
      codigo: str(x.codigoInterno) || str(x.codigoAdicional),
      descripcion: str(x.descripcion),
      cantidad: str(x.cantidad),
    })),
  }));
  const primero = destinatarios[0];
  return {
    tipo: 'guiaRemision',
    razonSocial: str(it.razonSocial),
    nombreComercial: str(it.nombreComercial),
    ruc: str(it.ruc),
    dirMatriz: str(it.dirMatriz),
    dirEstablecimiento: str(inf.dirEstablecimiento),
    obligadoContabilidad: str(inf.obligadoContabilidad) || 'NO',
    contribuyenteEspecial: str(inf.contribuyenteEspecial),
    contribuyenteRimpe: str(it.contribuyenteRimpe),
    agenteRetencion: str(it.agenteRetencion),
    numero: `${str(it.estab)}-${str(it.ptoEmi)}-${str(it.secuencial)}`,
    claveAcceso: str(it.claveAcceso),
    ambiente: str(it.ambiente) === '2' ? 'PRODUCCIÓN' : 'PRUEBAS',
    fechaEmision: str(inf.fechaIniTransporte),
    comprador: { razonSocial: primero?.razonSocial ?? '', identificacion: primero?.identificacion ?? '', direccion: primero?.direccion ?? '' },
    detalles: [],
    totales: [],
    totalSinImpuestos: '0.00',
    totalDescuento: '0.00',
    propina: '0.00',
    importeTotal: '0.00',
    pagos: [],
    adicionales: asArray(((gr.infoAdicional ?? {}) as Dict).campoAdicional as Dict | Dict[]).map((c) => ({
      nombre: str((c as Dict)['@_nombre']),
      valor: str(c),
    })).filter((c) => c.nombre !== ACOMPANANTE_CAMPO),
    autorizacion: {
      numero: str(autorizacion.numeroAutorizacion) || str(it.claveAcceso),
      fecha: str(autorizacion.fechaAutorizacion),
      estado: str(autorizacion.estado),
    },
    guia: {
      dirPartida: str(inf.dirPartida),
      transportista: { razonSocial: str(inf.razonSocialTransportista), identificacion: str(inf.rucTransportista), placa: str(inf.placa) },
      acompanante: str(asArray(((gr.infoAdicional ?? {}) as Dict).campoAdicional as Dict | Dict[]).find((c) => str((c as Dict)['@_nombre']) === ACOMPANANTE_CAMPO)),
      fechaIni: str(inf.fechaIniTransporte),
      fechaFin: str(inf.fechaFinTransporte),
      destinatarios,
    },
  };
}

const IMPUESTO_RETENIDO: Record<string, string> = { '1': 'RENTA', '2': 'IVA', '6': 'ISD' };
const DOC_SUSTENTO: Record<string, string> = { '01': 'FACTURA', '03': 'LIQ. COMPRA', '04': 'NOTA CRÉDITO', '05': 'NOTA DÉBITO' };

/** Comprobante de retención 2.0.0: una o más facturas sustento con sus retenciones. */
function parseRetencion(ret: Dict, autorizacion: Dict): RideFactura {
  const it = (ret.infoTributaria ?? {}) as Dict;
  const inf = (ret.infoCompRetencion ?? {}) as Dict;
  const docs = asArray(((ret.docsSustento ?? {}) as Dict).docSustento as Dict | Dict[]);
  const retenciones = docs.flatMap((d) => {
    const num = str(d.numDocSustento);
    const numero = /^\d{15}$/.test(num) ? `${num.slice(0, 3)}-${num.slice(3, 6)}-${num.slice(6)}` : num;
    return asArray(((d.retenciones ?? {}) as Dict).retencion as Dict | Dict[]).map((r) => ({
      comprobante: DOC_SUSTENTO[str(d.codDocSustento)] ?? str(d.codDocSustento),
      numero,
      fechaEmision: str(d.fechaEmisionDocSustento),
      impuesto: IMPUESTO_RETENIDO[str(r.codigo)] ?? str(r.codigo),
      codigo: str(r.codigoRetencion),
      baseImponible: str(r.baseImponible),
      porcentaje: str(r.porcentajeRetener),
      valorRetenido: str(r.valorRetenido),
    }));
  });
  const total = retenciones.reduce((sum, r) => sum + Math.round((Number(r.valorRetenido) || 0) * 100), 0);
  return {
    tipo: 'retencion',
    razonSocial: str(it.razonSocial),
    nombreComercial: str(it.nombreComercial),
    ruc: str(it.ruc),
    dirMatriz: str(it.dirMatriz),
    dirEstablecimiento: str(inf.dirEstablecimiento),
    obligadoContabilidad: str(inf.obligadoContabilidad) || 'NO',
    contribuyenteEspecial: str(inf.contribuyenteEspecial),
    contribuyenteRimpe: str(it.contribuyenteRimpe),
    agenteRetencion: str(it.agenteRetencion),
    numero: `${str(it.estab)}-${str(it.ptoEmi)}-${str(it.secuencial)}`,
    claveAcceso: str(it.claveAcceso),
    ambiente: str(it.ambiente) === '2' ? 'PRODUCCIÓN' : 'PRUEBAS',
    fechaEmision: str(inf.fechaEmision),
    comprador: {
      razonSocial: str(inf.razonSocialSujetoRetenido),
      identificacion: str(inf.identificacionSujetoRetenido),
      direccion: '',
    },
    detalles: [],
    totales: [],
    totalSinImpuestos: '0.00',
    totalDescuento: '0.00',
    propina: '0.00',
    importeTotal: (total / 100).toFixed(2),
    pagos: [],
    adicionales: asArray(((ret.infoAdicional ?? {}) as Dict).campoAdicional as Dict | Dict[]).map((c) => ({
      nombre: str((c as Dict)['@_nombre']),
      valor: str(c),
    })),
    autorizacion: {
      numero: str(autorizacion.numeroAutorizacion) || str(it.claveAcceso),
      fecha: str(autorizacion.fechaAutorizacion),
      estado: str(autorizacion.estado),
    },
    periodoFiscal: str(inf.periodoFiscal),
    retenciones,
  };
}

/** Tabla 17 del SRI: código de porcentaje de IVA → tarifa. */
const TARIFA_POR_CODIGO: Record<string, string> = { '0': '0', '2': '12', '3': '14', '4': '15', '5': '5', '8': '8', '10': '13' };

const asArray = <T,>(value: T | T[] | undefined | null): T[] => (value == null ? [] : Array.isArray(value) ? value : [value]);
const str = (value: unknown) => (value == null ? '' : typeof value === 'object' ? String((value as Dict)['#text'] ?? '') : String(value)).trim();

/** Lee el XML autorizado (<autorizacion> con el comprobante en CDATA) o el comprobante firmado. */
export function parseRide(xml: string): RideFactura {
  const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, trimValues: true, cdataPropName: false });
  const root = parser.parse(xml) as Dict;
  let autorizacion: Dict = {};
  let comprobanteXml = xml;
  if (root.autorizacion) {
    autorizacion = root.autorizacion as Dict;
    comprobanteXml = str(autorizacion.comprobante);
  }
  const doc = parser.parse(comprobanteXml) as Dict;
  if (doc.comprobanteRetencion) return parseRetencion(doc.comprobanteRetencion as Dict, autorizacion);
  if (doc.guiaRemision) return parseGuia(doc.guiaRemision as Dict, autorizacion);
  const tipo = (
    doc.notaCredito ? 'notaCredito' : doc.notaDebito ? 'notaDebito' : doc.liquidacionCompra ? 'liquidacionCompra' : 'factura'
  ) as Exclude<RideTipo, 'retencion' | 'guiaRemision'>;
  const factura = (doc.factura ?? doc.notaCredito ?? doc.notaDebito ?? doc.liquidacionCompra) as Dict | undefined;
  if (!factura) throw new Error('El XML no contiene un comprobante electrónico reconocido.');
  const it = (factura.infoTributaria ?? {}) as Dict;
  const inf =
    ((tipo === 'notaCredito'
      ? factura.infoNotaCredito
      : tipo === 'notaDebito'
        ? factura.infoNotaDebito
        : tipo === 'liquidacionCompra'
          ? factura.infoLiquidacionCompra
          : factura.infoFactura) as Dict) ?? {};
  // En la nota de débito, cada motivo (razón y valor) se muestra como una línea del detalle.
  const detallesXml =
    tipo === 'notaDebito'
      ? asArray(((factura.motivos ?? {}) as Dict).motivo as Dict | Dict[]).map((m): Dict => ({
          codigoPrincipal: '',
          cantidad: '1.00',
          descripcion: str(m.razon),
          precioUnitario: str(m.valor),
          descuento: '0.00',
          precioTotalSinImpuesto: str(m.valor),
        }))
      : asArray(((factura.detalles ?? {}) as Dict).detalle as Dict | Dict[]);

  return {
    tipo,
    ...(tipo === 'notaCredito' || tipo === 'notaDebito'
      ? {
          docModificado: {
            tipo: str(inf.codDocModificado) === '01' ? 'FACTURA' : str(inf.codDocModificado),
            numero: str(inf.numDocModificado),
            fechaEmision: str(inf.fechaEmisionDocSustento),
          },
          motivo: tipo === 'notaDebito' ? 'Ver los motivos en el detalle' : str(inf.motivo),
        }
      : {}),
    razonSocial: str(it.razonSocial),
    nombreComercial: str(it.nombreComercial),
    ruc: str(it.ruc),
    dirMatriz: str(it.dirMatriz),
    dirEstablecimiento: str(inf.dirEstablecimiento),
    obligadoContabilidad: str(inf.obligadoContabilidad) || 'NO',
    contribuyenteEspecial: str(inf.contribuyenteEspecial),
    contribuyenteRimpe: str(it.contribuyenteRimpe),
    agenteRetencion: str(it.agenteRetencion),
    numero: `${str(it.estab)}-${str(it.ptoEmi)}-${str(it.secuencial)}`,
    claveAcceso: str(it.claveAcceso),
    ambiente: str(it.ambiente) === '2' ? 'PRODUCCIÓN' : 'PRUEBAS',
    fechaEmision: str(inf.fechaEmision),
    // En la liquidación de compra, el "comprador" del RIDE es el proveedor (vendedor sin factura).
    comprador: {
      razonSocial: str(inf.razonSocialComprador) || str(inf.razonSocialProveedor),
      identificacion: str(inf.identificacionComprador) || str(inf.identificacionProveedor),
      direccion: str(inf.direccionComprador) || str(inf.direccionProveedor),
    },
    detalles: detallesXml.map((d) => ({
      codigo: str(d.codigoPrincipal) || str(d.codigoInterno),
      cantidad: str(d.cantidad),
      descripcion: str(d.descripcion),
      precioUnitario: str(d.precioUnitario),
      descuento: str(d.descuento),
      total: str(d.precioTotalSinImpuesto),
    })),
    totales: asArray(
      (tipo === 'notaDebito'
        ? ((inf.impuestos ?? {}) as Dict).impuesto
        : ((inf.totalConImpuestos ?? {}) as Dict).totalImpuesto) as Dict | Dict[]
    ).map((t) => ({
      codigoPorcentaje: str(t.codigoPorcentaje),
      // La nota de crédito no trae <tarifa> en los totales: se deduce del código.
      tarifa: str(t.tarifa) || TARIFA_POR_CODIGO[str(t.codigoPorcentaje)] || '0',
      baseImponible: str(t.baseImponible),
      valor: str(t.valor),
    })),
    totalSinImpuestos: str(inf.totalSinImpuestos),
    totalDescuento:
      str(inf.totalDescuento) ||
      detallesXml.reduce((sum, d) => sum + (Number(str(d.descuento)) || 0), 0).toFixed(2),
    propina: str(inf.propina) || '0.00',
    importeTotal: str(inf.importeTotal) || str(inf.valorModificacion) || str(inf.valorTotal),
    pagos: asArray(((inf.pagos ?? {}) as Dict).pago as Dict | Dict[]).map((p) => ({
      formaPago: str(p.formaPago),
      total: str(p.total),
      ...(str(p.plazo) ? { plazo: str(p.plazo), unidadTiempo: str(p.unidadTiempo) || 'dias' } : {}),
    })),
    adicionales: asArray(((factura.infoAdicional ?? {}) as Dict).campoAdicional as Dict | Dict[]).map((c) => ({
      nombre: str((c as Dict)['@_nombre']),
      valor: str(c),
    })),
    autorizacion: {
      numero: str(autorizacion.numeroAutorizacion) || str(it.claveAcceso),
      fecha: str(autorizacion.fechaAutorizacion),
      estado: str(autorizacion.estado),
    },
  };
}

const FORMAS_PAGO: Record<string, string> = {
  '01': 'SIN UTILIZACIÓN DEL SISTEMA FINANCIERO',
  '15': 'COMPENSACIÓN DE DEUDAS',
  '16': 'TARJETA DE DÉBITO',
  '17': 'DINERO ELECTRÓNICO',
  '18': 'TARJETA PREPAGO',
  '19': 'TARJETA DE CRÉDITO',
  '20': 'OTROS CON UTILIZACIÓN DEL SISTEMA FINANCIERO',
  '21': 'ENDOSO DE TÍTULOS',
};

const money = (value: string) => (Number(value) || 0).toFixed(2);

/** Fecha de autorización legible: 2026-12-03T08:40:12-05:00 → 03/12/2026 08:40:12 */
export function formatFechaAutorizacion(value: string) {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}` : value;
}

// ---------- Dibujo ----------

const A4 = { w: 595.28, h: 841.89 };
const M = 28;
const GRIS = rgb(0.45, 0.45, 0.45);
const LINEA = rgb(0.6, 0.6, 0.6);
const NEGRO = rgb(0, 0, 0);

type Fonts = { r: PDFFont; b: PDFFont };

/** Helvetica estándar solo codifica WinAnsi: se reemplazan los caracteres que no puede dibujar. */
const safe = (font: PDFFont, text: string) =>
  Array.from(text.normalize('NFC'))
    .map((ch) => {
      try {
        font.encodeText(ch);
        return ch;
      } catch {
        return '?';
      }
    })
    .join('');

function wrap(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const parrafo of safe(font, text).split(/\n/)) {
    let line = '';
    for (const palabra of parrafo.split(/\s+/)) {
      const tentativa = line ? `${line} ${palabra}` : palabra;
      if (font.widthOfTextAtSize(tentativa, size) <= maxWidth) {
        line = tentativa;
        continue;
      }
      if (line) lines.push(line);
      // Palabra más larga que el ancho (por ejemplo, la clave de acceso): se corta.
      let resto = palabra;
      while (font.widthOfTextAtSize(resto, size) > maxWidth && resto.length > 1) {
        let corte = resto.length - 1;
        while (corte > 1 && font.widthOfTextAtSize(resto.slice(0, corte), size) > maxWidth) corte -= 1;
        lines.push(resto.slice(0, corte));
        resto = resto.slice(corte);
      }
      line = resto;
    }
    lines.push(line);
  }
  return lines;
}

function text(page: PDFPage, font: PDFFont, value: string, x: number, y: number, size = 8, color = NEGRO) {
  page.drawText(safe(font, value), { x, y, size, font, color });
}

function textRight(page: PDFPage, font: PDFFont, value: string, xRight: number, y: number, size = 8) {
  const v = safe(font, value);
  page.drawText(v, { x: xRight - font.widthOfTextAtSize(v, size), y, size, font, color: NEGRO });
}

function box(page: PDFPage, x: number, yTop: number, w: number, h: number) {
  page.drawRectangle({ x, y: yTop - h, width: w, height: h, borderColor: LINEA, borderWidth: 0.8 });
}

function barcode(page: PDFPage, digits: string, x: number, y: number, width: number, height: number) {
  const widths = code128Widths(digits);
  const quiet = 10;
  const modulos = widths.reduce((a, b) => a + b, 0) + quiet * 2;
  const modulo = width / modulos;
  let cursor = x + quiet * modulo;
  widths.forEach((w, i) => {
    if (i % 2 === 0) page.drawRectangle({ x: cursor, y, width: w * modulo, height, color: NEGRO });
    cursor += w * modulo;
  });
}

const etiquetaIva = (codigo: string, tarifa: string) => {
  if (codigo === '6') return 'NO OBJETO DE IVA';
  if (codigo === '7') return 'EXENTO DE IVA';
  return `${Number(tarifa) || 0}%`;
};

export type RideOptions = {
  /** Logo del emisor (PNG o JPG). Si falla al incrustarlo, el RIDE sale sin logo. */
  logo?: { bytes: Uint8Array; type: 'png' | 'jpg' } | null;
};

/** Tamaño máximo del logo dentro del recuadro del emisor (puntos PDF). */
export const RIDE_LOGO_MAX = { w: 170, h: 60 };

export async function buildRidePdf(r: RideFactura, options: RideOptions = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const esNota = r.tipo === 'notaCredito' || r.tipo === 'notaDebito';
  const nombreDoc =
    r.tipo === 'retencion'
      ? 'Comprobante de retención'
      : r.tipo === 'guiaRemision'
        ? 'Guía de remisión'
        : r.tipo === 'liquidacionCompra'
          ? 'Liquidación de compra'
          : r.tipo === 'notaDebito'
        ? 'Nota de débito'
        : esNota
          ? 'Nota de crédito'
          : 'Factura';
  pdf.setTitle(`RIDE ${nombreDoc} ${r.numero}`);
  pdf.setAuthor(r.razonSocial);
  pdf.setProducer('ContabFlow');
  const f: Fonts = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const ancho = A4.w - M * 2;

  let page = pdf.addPage([A4.w, A4.h]);
  let y = A4.h - M;

  // --- Emisor (izquierda) ---
  const colIzq = ancho * 0.48;
  const colDer = ancho - colIzq - 8;
  const xDer = M + colIzq + 8;
  let yi = y - 18;
  if (options.logo) {
    try {
      const imagen =
        options.logo.type === 'png' ? await pdf.embedPng(options.logo.bytes) : await pdf.embedJpg(options.logo.bytes);
      const maxW = Math.min(RIDE_LOGO_MAX.w, colIzq - 16);
      const escala = Math.min(1, maxW / imagen.width, RIDE_LOGO_MAX.h / imagen.height);
      const w = imagen.width * escala;
      const h = imagen.height * escala;
      page.drawImage(imagen, { x: M + 8, y: y - 8 - h, width: w, height: h });
      yi = y - 8 - h - 16;
    } catch (error) {
      console.warn('RIDE sin logo: no se pudo incrustar la imagen.', (error as Error).message);
    }
  }
  for (const linea of wrap(f.b, r.razonSocial, 11, colIzq - 16)) {
    text(page, f.b, linea, M + 8, yi, 11);
    yi -= 14;
  }
  if (r.nombreComercial && r.nombreComercial !== r.razonSocial) {
    for (const linea of wrap(f.r, r.nombreComercial, 9, colIzq - 16)) {
      text(page, f.r, linea, M + 8, yi, 9);
      yi -= 12;
    }
  }
  yi -= 6;
  const etiquetaValor = (etiqueta: string, valor: string) => {
    text(page, f.b, etiqueta, M + 8, yi, 7.5);
    yi -= 10;
    for (const linea of wrap(f.r, valor || '-', 8, colIzq - 16)) {
      text(page, f.r, linea, M + 8, yi, 8);
      yi -= 10;
    }
    yi -= 4;
  };
  etiquetaValor('Dirección matriz:', r.dirMatriz);
  etiquetaValor('Dirección sucursal:', r.dirEstablecimiento);
  if (r.contribuyenteEspecial) etiquetaValor('Contribuyente especial Nro.:', r.contribuyenteEspecial);
  etiquetaValor('Obligado a llevar contabilidad:', r.obligadoContabilidad);
  if (r.agenteRetencion) etiquetaValor('Agente de Retención Resolución No.:', r.agenteRetencion);
  if (r.contribuyenteRimpe) {
    for (const linea of wrap(f.b, r.contribuyenteRimpe, 8, colIzq - 16)) {
      text(page, f.b, linea, M + 8, yi, 8);
      yi -= 10;
    }
  }

  // --- Comprobante (derecha) ---
  let yd = y - 18;
  text(page, f.b, `R.U.C.: ${r.ruc}`, xDer + 8, yd, 10);
  yd -= 18;
  text(page, f.b, nombreDoc.toUpperCase(), xDer + 8, yd, 13);
  yd -= 15;
  text(page, f.r, `No. ${r.numero}`, xDer + 8, yd, 10);
  yd -= 16;
  text(page, f.b, 'NÚMERO DE AUTORIZACIÓN', xDer + 8, yd, 7.5);
  yd -= 10;
  for (const linea of wrap(f.r, r.autorizacion.numero, 7.5, colDer - 16)) {
    text(page, f.r, linea, xDer + 8, yd, 7.5);
    yd -= 9;
  }
  yd -= 4;
  text(page, f.b, 'FECHA Y HORA DE AUTORIZACIÓN:', xDer + 8, yd, 7.5);
  text(page, f.r, formatFechaAutorizacion(r.autorizacion.fecha) || '-', xDer + 152, yd, 7.5);
  yd -= 12;
  text(page, f.b, 'AMBIENTE:', xDer + 8, yd, 7.5);
  text(page, f.r, r.ambiente, xDer + 152, yd, 7.5);
  yd -= 12;
  text(page, f.b, 'EMISIÓN:', xDer + 8, yd, 7.5);
  text(page, f.r, 'NORMAL', xDer + 152, yd, 7.5);
  yd -= 14;
  text(page, f.b, 'CLAVE DE ACCESO', xDer + 8, yd, 7.5);
  yd -= 40;
  barcode(page, r.claveAcceso, xDer + 6, yd, colDer - 12, 34);
  yd -= 10;
  for (const linea of wrap(f.r, r.claveAcceso, 7, colDer - 16)) {
    text(page, f.r, linea, xDer + 8, yd, 7);
    yd -= 9;
  }

  // Ambos recuadros con la altura del contenido más largo.
  const altoCabecera = Math.max(y - yi, y - yd) + 6;
  box(page, M, y, colIzq, altoCabecera);
  box(page, xDer, y, colDer, altoCabecera);
  y -= altoCabecera + 8;

  if (r.tipo === 'retencion') {
    drawRetencionBody({ pdf, page, f, r, y, ancho, nombreDoc });
    return finish(pdf, f);
  }
  if (r.tipo === 'guiaRemision') {
    drawGuiaBody({ pdf, page, f, r, y, ancho, nombreDoc });
    return finish(pdf, f);
  }

  // --- Comprador (y, en la nota de crédito, el comprobante que se modifica) ---
  const lineasMotivo = esNota ? wrap(f.r, r.motivo || '-', 8, ancho - 160).slice(0, 3) : [];
  const altoComprador = esNota ? 46 + 26 + lineasMotivo.length * 11 : 46;
  box(page, M, y, ancho, altoComprador);
  text(page, f.b, 'Razón social / Nombres y apellidos:', M + 8, y - 14, 8);
  text(page, f.r, wrap(f.r, r.comprador.razonSocial, 8, ancho * 0.42)[0] ?? '', M + 150, y - 14, 8);
  text(page, f.b, 'Identificación:', M + ancho * 0.7, y - 14, 8);
  text(page, f.r, r.comprador.identificacion, M + ancho * 0.7 + 62, y - 14, 8);
  text(page, f.b, 'Fecha de emisión:', M + 8, y - 27, 8);
  text(page, f.r, r.fechaEmision, M + 150, y - 27, 8);
  if (esNota) {
    const yNc = y - 40;
    page.drawLine({ start: { x: M + 6, y: yNc + 7 }, end: { x: M + ancho - 6, y: yNc + 7 }, thickness: 0.4, color: LINEA });
    text(page, f.b, 'Comprobante que se modifica:', M + 8, yNc - 6, 8);
    text(page, f.r, `${r.docModificado?.tipo || 'FACTURA'} ${r.docModificado?.numero || ''}`, M + 150, yNc - 6, 8);
    text(page, f.b, 'Fecha de emisión (comprobante a modificar):', M + ancho * 0.55, yNc - 6, 8);
    text(page, f.r, r.docModificado?.fechaEmision || '', M + ancho - 60, yNc - 6, 8);
    text(page, f.b, 'Razón de modificación:', M + 8, yNc - 19, 8);
    lineasMotivo.forEach((linea, i) => text(page, f.r, linea, M + 150, yNc - 19 - i * 11, 8));
  } else {
    text(page, f.b, 'Dirección:', M + 8, y - 40, 8);
    text(page, f.r, wrap(f.r, r.comprador.direccion, 8, ancho - 160)[0] ?? '', M + 150, y - 40, 8);
  }
  y -= altoComprador + 8;

  // --- Detalle ---
  const cols = [
    { t: 'Cód. principal', w: 70, a: 'l' as const },
    { t: 'Cant.', w: 45, a: 'r' as const },
    { t: 'Descripción', w: ancho - 70 - 45 - 70 - 60 - 70, a: 'l' as const },
    { t: 'Precio unitario', w: 70, a: 'r' as const },
    { t: 'Descuento', w: 60, a: 'r' as const },
    { t: 'Precio total', w: 70, a: 'r' as const },
  ];
  const cabeceraTabla = () => {
    page.drawRectangle({ x: M, y: y - 16, width: ancho, height: 16, color: rgb(0.92, 0.92, 0.92), borderColor: LINEA, borderWidth: 0.6 });
    let x = M;
    for (const c of cols) {
      if (c.a === 'l') text(page, f.b, c.t, x + 4, y - 11, 7.5);
      else textRight(page, f.b, c.t, x + c.w - 4, y - 11, 7.5);
      x += c.w;
    }
    y -= 16;
  };
  cabeceraTabla();

  for (const d of r.detalles) {
    const lineasDesc = wrap(f.r, d.descripcion, 7.5, cols[2].w - 8);
    const alto = Math.max(1, lineasDesc.length) * 9.5 + 6;
    if (y - alto < M + 40) {
      page = pdf.addPage([A4.w, A4.h]);
      y = A4.h - M;
      text(page, f.r, `${nombreDoc} ${r.numero} (continuación)`, M, y - 10, 8, GRIS);
      y -= 20;
      cabeceraTabla();
    }
    page.drawRectangle({ x: M, y: y - alto, width: ancho, height: alto, borderColor: LINEA, borderWidth: 0.4 });
    const yTexto = y - 11;
    let x = M;
    text(page, f.r, d.codigo, x + 4, yTexto, 7.5);
    x += cols[0].w;
    textRight(page, f.r, d.cantidad, x + cols[1].w - 4, yTexto, 7.5);
    x += cols[1].w;
    lineasDesc.forEach((linea, i) => text(page, f.r, linea, x + 4, yTexto - i * 9.5, 7.5));
    x += cols[2].w;
    textRight(page, f.r, money(d.precioUnitario), x + cols[3].w - 4, yTexto, 7.5);
    x += cols[3].w;
    textRight(page, f.r, money(d.descuento), x + cols[4].w - 4, yTexto, 7.5);
    x += cols[4].w;
    textRight(page, f.r, money(d.total), x + cols[5].w - 4, yTexto, 7.5);
    y -= alto;
  }
  y -= 10;

  // --- Totales (derecha) e información adicional / pagos (izquierda) ---
  const filasTotales: [string, string][] = [];
  const gravadas = r.totales.filter((t) => !['0', '6', '7'].includes(t.codigoPorcentaje));
  for (const t of gravadas) filasTotales.push([`SUBTOTAL ${etiquetaIva(t.codigoPorcentaje, t.tarifa)}`, money(t.baseImponible)]);
  const base = (codigo: string) => money(String(r.totales.filter((t) => t.codigoPorcentaje === codigo).reduce((s, t) => s + (Number(t.baseImponible) || 0), 0)));
  filasTotales.push(['SUBTOTAL 0%', base('0')]);
  filasTotales.push(['SUBTOTAL NO OBJETO DE IVA', base('6')]);
  filasTotales.push(['SUBTOTAL EXENTO DE IVA', base('7')]);
  filasTotales.push(['SUBTOTAL SIN IMPUESTOS', money(r.totalSinImpuestos)]);
  filasTotales.push(['TOTAL DESCUENTO', money(r.totalDescuento)]);
  for (const t of gravadas) filasTotales.push([`IVA ${etiquetaIva(t.codigoPorcentaje, t.tarifa)}`, money(t.valor)]);
  if (!gravadas.length) filasTotales.push(['IVA', '0.00']);
  if (r.tipo === 'factura') filasTotales.push(['PROPINA', money(r.propina)]);
  filasTotales.push([esNota ? 'VALOR TOTAL DE LA NOTA' : 'VALOR TOTAL', money(r.importeTotal)]);

  const altoTotales = filasTotales.length * 13 + 6;
  const altoIzq = 20 + Math.max(r.adicionales.length, 1) * 11 + 30 + r.pagos.length * 11;
  if (y - Math.max(altoTotales, altoIzq) < M) {
    page = pdf.addPage([A4.w, A4.h]);
    y = A4.h - M;
  }

  const anchoTot = 200;
  const xTot = M + ancho - anchoTot;
  box(page, xTot, y, anchoTot, altoTotales);
  let yt = y - 12;
  filasTotales.forEach(([etiqueta, valor], i) => {
    const ultima = i === filasTotales.length - 1;
    text(page, ultima ? f.b : f.r, etiqueta, xTot + 6, yt, 7.5);
    textRight(page, ultima ? f.b : f.r, valor, xTot + anchoTot - 6, yt, ultima ? 9 : 7.5);
    yt -= 13;
  });

  const anchoIzq = ancho - anchoTot - 10;
  let yl = y;
  if (r.adicionales.length) {
    const alto = 18 + r.adicionales.length * 11;
    box(page, M, yl, anchoIzq, alto);
    text(page, f.b, 'Información adicional', M + 6, yl - 12, 8);
    r.adicionales.forEach((c, i) => {
      text(page, f.b, `${c.nombre}:`, M + 6, yl - 24 - i * 11, 7.5);
      text(page, f.r, wrap(f.r, c.valor, 7.5, anchoIzq - 100)[0] ?? '', M + 90, yl - 24 - i * 11, 7.5);
    });
    yl -= alto + 8;
  }
  if (r.pagos.length || !esNota) {
    // La nota de crédito no lleva forma de pago; la factura y la nota de débito sí.
    const altoPagos = 30 + Math.max(r.pagos.length, 1) * 11;
    box(page, M, yl, anchoIzq, altoPagos);
    text(page, f.b, 'Forma de pago', M + 6, yl - 12, 8);
    textRight(page, f.b, 'Valor', M + anchoIzq - 6, yl - 12, 8);
    r.pagos.forEach((p, i) => {
      const plazo = p.plazo ? ` · PLAZO ${p.plazo} ${String(p.unidadTiempo || 'dias').toUpperCase()}` : '';
      text(page, f.r, `${p.formaPago} - ${FORMAS_PAGO[p.formaPago] ?? 'OTRA'}${plazo}`, M + 6, yl - 26 - i * 11, 7.5);
      textRight(page, f.r, money(p.total), M + anchoIzq - 6, yl - 26 - i * 11, 7.5);
    });
  }

  return finish(pdf, f);
}

/** Pie en todas las páginas y bytes del PDF. */
function finish(pdf: PDFDocument, f: Fonts) {
  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    text(p, f.r, `Documento generado por ContabFlow a partir del XML autorizado por el SRI · Página ${i + 1} de ${paginas.length}`, M, 14, 6.5, GRIS);
  });
  return pdf.save();
}

/** Cuerpo del comprobante de retención: sujeto retenido, tabla de retenciones y total. */
function drawRetencionBody({
  pdf,
  page: primera,
  f,
  r,
  y: yInicial,
  ancho,
  nombreDoc,
}: {
  pdf: PDFDocument;
  page: PDFPage;
  f: Fonts;
  r: RideFactura;
  y: number;
  ancho: number;
  nombreDoc: string;
}) {
  let page = primera;
  let y = yInicial;
  box(page, M, y, ancho, 46);
  text(page, f.b, 'Razón social / Nombres y apellidos:', M + 8, y - 14, 8);
  text(page, f.r, wrap(f.r, r.comprador.razonSocial, 8, ancho * 0.42)[0] ?? '', M + 150, y - 14, 8);
  text(page, f.b, 'Identificación:', M + ancho * 0.7, y - 14, 8);
  text(page, f.r, r.comprador.identificacion, M + ancho * 0.7 + 62, y - 14, 8);
  text(page, f.b, 'Fecha de emisión:', M + 8, y - 27, 8);
  text(page, f.r, r.fechaEmision, M + 150, y - 27, 8);
  text(page, f.b, 'Período fiscal:', M + ancho * 0.7, y - 27, 8);
  text(page, f.r, r.periodoFiscal || '', M + ancho * 0.7 + 62, y - 27, 8);
  y -= 46 + 8;

  const cols = [
    { t: 'Comprobante', w: 62, a: 'l' as const },
    { t: 'Número', w: 92, a: 'l' as const },
    { t: 'Fecha emisión', w: 60, a: 'l' as const },
    { t: 'Impuesto', w: 48, a: 'l' as const },
    { t: 'Código', w: 42, a: 'l' as const },
    { t: 'Base imponible', w: 70, a: 'r' as const },
    { t: '% retención', w: 55, a: 'r' as const },
    { t: 'Valor retenido', w: ancho - 62 - 92 - 60 - 48 - 42 - 70 - 55, a: 'r' as const },
  ];
  const cabecera = () => {
    page.drawRectangle({ x: M, y: y - 16, width: ancho, height: 16, color: rgb(0.92, 0.92, 0.92), borderColor: LINEA, borderWidth: 0.6 });
    let x = M;
    for (const c of cols) {
      if (c.a === 'l') text(page, f.b, c.t, x + 4, y - 11, 7.5);
      else textRight(page, f.b, c.t, x + c.w - 4, y - 11, 7.5);
      x += c.w;
    }
    y -= 16;
  };
  cabecera();
  for (const ret of r.retenciones ?? []) {
    if (y - 16 < M + 60) {
      page = pdf.addPage([A4.w, A4.h]);
      y = A4.h - M;
      text(page, f.r, `${nombreDoc} ${r.numero} (continuación)`, M, y - 10, 8, GRIS);
      y -= 20;
      cabecera();
    }
    page.drawRectangle({ x: M, y: y - 16, width: ancho, height: 16, borderColor: LINEA, borderWidth: 0.4 });
    const valores = [ret.comprobante, ret.numero, ret.fechaEmision, ret.impuesto, ret.codigo, money(ret.baseImponible), money(ret.porcentaje), money(ret.valorRetenido)];
    let x = M;
    cols.forEach((c, i) => {
      if (c.a === 'l') text(page, f.r, valores[i], x + 4, y - 11, 7.5);
      else textRight(page, f.r, valores[i], x + c.w - 4, y - 11, 7.5);
      x += c.w;
    });
    y -= 16;
  }
  y -= 10;

  const totalPor = (impuesto: string) =>
    (r.retenciones ?? []).filter((x) => x.impuesto === impuesto).reduce((s, x) => s + Math.round((Number(x.valorRetenido) || 0) * 100), 0) / 100;
  const filas: [string, string][] = [
    ['RETENCIÓN RENTA', totalPor('RENTA').toFixed(2)],
    ['RETENCIÓN IVA', totalPor('IVA').toFixed(2)],
    ['TOTAL RETENIDO', money(r.importeTotal)],
  ];
  if (y - 60 < M) {
    page = pdf.addPage([A4.w, A4.h]);
    y = A4.h - M;
  }
  const anchoTot = 200;
  const xTot = M + ancho - anchoTot;
  box(page, xTot, y, anchoTot, filas.length * 13 + 6);
  filas.forEach(([etiqueta, valor], i) => {
    const ultima = i === filas.length - 1;
    text(page, ultima ? f.b : f.r, etiqueta, xTot + 6, y - 12 - i * 13, 7.5);
    textRight(page, ultima ? f.b : f.r, valor, xTot + anchoTot - 6, y - 12 - i * 13, ultima ? 9 : 7.5);
  });
  if (r.adicionales.length) {
    const anchoIzq = ancho - anchoTot - 10;
    box(page, M, y, anchoIzq, 18 + r.adicionales.length * 11);
    text(page, f.b, 'Información adicional', M + 6, y - 12, 8);
    r.adicionales.forEach((c, i) => {
      text(page, f.b, `${c.nombre}:`, M + 6, y - 24 - i * 11, 7.5);
      text(page, f.r, wrap(f.r, c.valor, 7.5, anchoIzq - 100)[0] ?? '', M + 90, y - 24 - i * 11, 7.5);
    });
  }
}

/** Cuerpo de la guía de remisión: traslado, transportista y, por destinatario, sus productos. */
function drawGuiaBody({
  pdf,
  page: primera,
  f,
  r,
  y: yInicial,
  ancho,
  nombreDoc,
}: {
  pdf: PDFDocument;
  page: PDFPage;
  f: Fonts;
  r: RideFactura;
  y: number;
  ancho: number;
  nombreDoc: string;
}) {
  const g = r.guia!;
  let page = primera;
  let y = yInicial;
  const nuevaPagina = () => {
    page = pdf.addPage([A4.w, A4.h]);
    y = A4.h - M;
    text(page, f.r, `${nombreDoc} ${r.numero} (continuación)`, M, y - 10, 8, GRIS);
    y -= 20;
  };
  const fila = (etiqueta: string, valor: string, x: number, yy: number, anchoValor: number) => {
    text(page, f.b, etiqueta, x, yy, 8);
    text(page, f.r, wrap(f.r, valor || '-', 8, anchoValor)[0] ?? '', x + 130, yy, 8);
  };

  // Traslado y transportista
  const extra = g.acompanante ? 13 : 0;
  box(page, M, y, ancho, 72 + extra);
  fila('Punto de partida:', g.dirPartida, M + 8, y - 14, ancho - 150);
  fila('Transportista:', g.transportista.razonSocial, M + 8, y - 27, ancho * 0.45);
  text(page, f.b, 'Identificación:', M + ancho * 0.62, y - 27, 8);
  text(page, f.r, g.transportista.identificacion, M + ancho * 0.62 + 62, y - 27, 8);
  if (extra) {
    fila('Acompañante:', g.acompanante, M + 8, y - 40, ancho - 150);
    y -= extra;
  }
  fila('Placa:', g.transportista.placa, M + 8, y - 40, ancho * 0.45);
  fila('Inicio del transporte:', g.fechaIni, M + 8, y - 53, 120);
  text(page, f.b, 'Fin del transporte:', M + ancho * 0.62, y - 53, 8);
  text(page, f.r, g.fechaFin, M + ancho * 0.62 + 78, y - 53, 8);
  y -= 72 + 8;

  const cols = [
    { t: 'Cantidad', w: 70, a: 'r' as const },
    { t: 'Descripción', w: ancho - 70 - 110, a: 'l' as const },
    { t: 'Código', w: 110, a: 'l' as const },
  ];
  for (const d of g.destinatarios) {
    const filas = (d.sustento ? 2 : 0) + 4;
    const alto = 12 + filas * 13;
    if (y - alto - 40 < M + 30) nuevaPagina();
    box(page, M, y, ancho, alto);
    let yy = y - 14;
    if (d.sustento) {
      fila('Comprobante de venta:', `FACTURA ${d.sustento.numero}`, M + 8, yy, ancho * 0.4);
      text(page, f.b, 'Fecha de emisión:', M + ancho * 0.62, yy, 8);
      text(page, f.r, d.sustento.fechaEmision, M + ancho * 0.62 + 72, yy, 8);
      yy -= 13;
      fila('Número de autorización:', d.sustento.autorizacion, M + 8, yy, ancho - 150);
      yy -= 13;
    }
    fila('Motivo del traslado:', d.motivo, M + 8, yy, ancho - 150);
    yy -= 13;
    fila('Destinatario:', d.razonSocial, M + 8, yy, ancho * 0.4);
    text(page, f.b, 'Identificación:', M + ancho * 0.62, yy, 8);
    text(page, f.r, d.identificacion, M + ancho * 0.62 + 62, yy, 8);
    yy -= 13;
    fila('Destino:', d.direccion, M + 8, yy, ancho - 150);
    yy -= 13;
    fila('Ruta:', [d.ruta, d.codEstabDestino ? `Establecimiento destino ${d.codEstabDestino}` : ''].filter(Boolean).join(' · '), M + 8, yy, ancho - 150);
    y -= alto;

    const cabecera = () => {
      page.drawRectangle({ x: M, y: y - 16, width: ancho, height: 16, color: rgb(0.92, 0.92, 0.92), borderColor: LINEA, borderWidth: 0.6 });
      let x = M;
      for (const c of cols) {
        if (c.a === 'l') text(page, f.b, c.t, x + 4, y - 11, 7.5);
        else textRight(page, f.b, c.t, x + c.w - 4, y - 11, 7.5);
        x += c.w;
      }
      y -= 16;
    };
    cabecera();
    for (const item of d.detalles) {
      const lineas = wrap(f.r, item.descripcion, 7.5, cols[1].w - 8);
      const altoFila = Math.max(1, lineas.length) * 9.5 + 6;
      if (y - altoFila < M + 30) {
        nuevaPagina();
        cabecera();
      }
      page.drawRectangle({ x: M, y: y - altoFila, width: ancho, height: altoFila, borderColor: LINEA, borderWidth: 0.4 });
      textRight(page, f.r, item.cantidad, M + cols[0].w - 4, y - 11, 7.5);
      lineas.forEach((linea, i) => text(page, f.r, linea, M + cols[0].w + 4, y - 11 - i * 9.5, 7.5));
      text(page, f.r, item.codigo, M + cols[0].w + cols[1].w + 4, y - 11, 7.5);
      y -= altoFila;
    }
    y -= 12;
  }
}
