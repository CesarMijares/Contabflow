/**
 * Retención que un cliente nos hace sobre una factura (H-25). Cálculo puro, sin Firestore.
 *
 * El porcentaje lo decide el cliente, que es el agente de retención: aquí no se exige nuestro
 * catálogo, solo que base × porcentaje coincida con lo retenido y que no pase de la factura.
 */
import { XMLParser } from 'fast-xml-parser';
import { HttpError } from '@/lib/http-error';
import { isForCompany, unwrapAuthorized, validAccessKey } from '@/lib/received-docs';

export type ReceivedWithholdingLine = {
  /** 1 = renta, 2 = IVA. */
  impuesto: '1' | '2';
  codigo: string;
  baseImponible: number;
  porcentaje: number;
  valorRetenido: number;
};

const clean = (v: unknown) => String(v ?? '').trim();
const cents = (v: unknown) => Math.round((Number(v) || 0) * 100);
const digits = (v: unknown) => clean(v).replace(/\D/g, '');
const asArray = <T>(v: T | T[] | undefined | null): T[] => (Array.isArray(v) ? v : v == null || (v as unknown) === '' ? [] : [v]);

export const withheldValue = (base: unknown, porcentaje: unknown) => Math.round((cents(base) * (Number(porcentaje) || 0)) / 100) / 100;

/** Número 001-001-000000001 a partir de 15 dígitos, con o sin guiones; null si no es válido. */
export function documentNumber(value: unknown): string | null {
  const parts = clean(value).split('-').map((p) => p.trim());
  if (parts.length === 3 && /^\d{3}$/.test(parts[0]) && /^\d{3}$/.test(parts[1]) && /^\d{1,9}$/.test(parts[2])) {
    return `${parts[0]}-${parts[1]}-${parts[2].padStart(9, '0')}`;
  }
  const d = digits(value);
  return parts.length === 1 && d.length === 15 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : null;
}

/** Autorización: clave de acceso (49), autorización antigua (37) o comprobante preimpreso (10). */
export function withholdingAuthorization(value: unknown) {
  const d = clean(value).replace(/\s/g, '');
  if (!/^(\d{10}|\d{37}|\d{49})$/.test(d)) {
    throw new HttpError('Ingresa la autorización de la retención: 49 dígitos, o 10 si es preimpresa.', 400, 'RET_REC_AUTORIZACION');
  }
  return d;
}

/** Valida las líneas contra la factura y devuelve los totales. */
export function normalizeReceivedLines(raw: unknown, invoice: { subtotal?: unknown; ivaTotal?: unknown; esApertura?: unknown }) {
  const fail = (m: string): never => {
    throw new HttpError(m, 400, 'RET_REC_LINEAS');
  };
  const lines: ReceivedWithholdingLine[] = asArray(raw as any[]).map((r: any) => {
    const impuesto = clean(r?.impuesto);
    if (impuesto !== '1' && impuesto !== '2') fail('Cada línea debe ser de renta o de IVA.');
    const base = cents(r?.baseImponible);
    const porcentaje = Number(r?.porcentaje);
    const valor = cents(r?.valorRetenido);
    if (base <= 0) fail('La base de cada retención debe ser mayor a cero.');
    if (!(porcentaje > 0 && porcentaje <= 100)) fail('El porcentaje de retención debe estar entre 0 y 100.');
    if (valor <= 0) fail('El valor retenido debe ser mayor a cero.');
    if (Math.abs(valor - cents(withheldValue(base / 100, porcentaje))) > 1) {
      fail(`El valor retenido (${(valor / 100).toFixed(2)}) no coincide con ${porcentaje} % de ${(base / 100).toFixed(2)}.`);
    }
    return { impuesto: impuesto as '1' | '2', codigo: clean(r?.codigo).slice(0, 5), baseImponible: base / 100, porcentaje, valorRetenido: valor / 100 };
  });
  if (!lines.length) fail('Registra al menos una retención de renta o de IVA.');
  const sum = (tipo: '1' | '2', campo: 'baseImponible' | 'valorRetenido') =>
    lines.filter((l) => l.impuesto === tipo).reduce((s, l) => s + cents(l[campo]), 0);
  // Los documentos de apertura no guardan subtotal ni IVA: ahí solo limita el saldo.
  if (invoice.esApertura !== true) {
    if (sum('1', 'baseImponible') > cents(invoice.subtotal) + 1) fail('La base de renta supera el subtotal de la factura.');
    if (sum('2', 'baseImponible') > cents(invoice.ivaTotal) + 1) fail('La base de la retención de IVA supera el IVA de la factura.');
  }
  const renta = sum('1', 'valorRetenido');
  const iva = sum('2', 'valorRetenido');
  return { lines, totalRenta: renta / 100, totalIva: iva / 100, total: (renta + iva) / 100 };
}

export type ParsedWithholding = {
  claveAcceso: string;
  numero: string;
  fecha: string;
  autorizacion: string;
  rucAgente: string;
  razonSocial: string;
  lines: ReceivedWithholdingLine[];
};

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });
const isoDate = (s: unknown) => clean(s).replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');

/**
 * Lee el XML autorizado de una retención (esquemas 1.0.0 y 2.0.0) y toma solo lo que corresponde
 * a la factura: el mismo comprobante puede sustentar varias.
 */
export function parseWithholdingXml(
  xml: string,
  expected: { rucEmpresa: string; rucCliente: string; numeroFactura: string }
): ParsedWithholding {
  const fail = (m: string): never => {
    throw new HttpError(m, 400, 'RET_REC_XML');
  };
  const { comprobante, estado, numeroAutorizacion } = unwrapAuthorized(xml);
  if (estado && estado.toUpperCase() !== 'AUTORIZADO') fail(`El comprobante no está autorizado (${estado}).`);
  let doc: any = null;
  try {
    doc = parser.parse(comprobante);
  } catch {
    fail('El XML no se pudo leer.');
  }
  const r = doc?.comprobanteRetencion;
  if (!r) fail('El XML no es un comprobante de retención.');
  const it = r.infoTributaria ?? {};
  const inf = r.infoCompRetencion ?? {};
  const clave = clean(it.claveAcceso);
  if (!validAccessKey(clave)) fail('La clave de acceso del XML no es válida.');
  if (!isForCompany(clean(inf.identificacionSujetoRetenido), expected.rucEmpresa)) fail('Esta retención no es para tu empresa: el RUC retenido es otro.');
  if (!isForCompany(expected.rucCliente, clean(it.ruc))) fail(`Esta retención la emitió ${clean(it.razonSocial) || 'otra empresa'}, no el cliente de la factura.`);

  const factura = digits(expected.numeroFactura);
  const v2 = asArray<any>(r.docsSustento?.docSustento)
    .filter((d) => digits(d?.numDocSustento) === factura)
    .flatMap((d) => asArray<any>(d?.retenciones?.retencion));
  const v1 = asArray<any>(r.impuestos?.impuesto).filter((d) => digits(d?.numDocSustento) === factura);
  const lines = [...v2, ...v1]
    .filter((l) => ['1', '2'].includes(clean(l?.codigo)) && cents(l?.valorRetenido) > 0)
    .map((l) => ({
      impuesto: clean(l.codigo) as '1' | '2',
      codigo: clean(l.codigoRetencion),
      baseImponible: Number(l.baseImponible) || 0,
      porcentaje: Number(l.porcentajeRetener) || 0,
      valorRetenido: Number(l.valorRetenido) || 0,
    }));
  if (!lines.length) fail(`El XML no trae valores retenidos sobre la factura ${expected.numeroFactura}.`);
  return {
    claveAcceso: clave,
    numero: `${clean(it.estab)}-${clean(it.ptoEmi)}-${clean(it.secuencial)}`,
    fecha: isoDate(inf.fechaEmision),
    autorizacion: digits(numeroAutorizacion) || clave,
    rucAgente: clean(it.ruc),
    razonSocial: clean(it.razonSocial),
    lines,
  };
}
