import { ACOMPANANTE_CAMPO } from '@/lib/delivery-guide';
import { fakeSriAuthorization, isBrowserE2E } from '@/lib/e2e-mode';
import {
  signCreditNoteXml,
  signDebitNoteXml,
  signDeliveryGuideXml,
  signInvoiceXml,
  signWithholdingCertificateXml,
  UnsuportedPkcs12Error,
  XmlFormatError,
} from 'ec-sri-invoice-signer';
// La librería firma liquidaciones de compra (acepta la raíz liquidacionCompra) pero no exporta
// una función propia: se usa la genérica, la misma que usan signInvoiceXml y las demás.
import { signDocumentXml } from 'ec-sri-invoice-signer/dist/src/signature/signature';

type SriEnvironment = 'pruebas' | 'produccion';

type FirmaConfig = {
  ambiente: SriEnvironment;
  codigo_establecimiento: string;
  punto_emision: string;
  direccion_matriz: string;
  direccion_establecimiento: string;
  nombre_comercial?: string;
};

type CompanyData = {
  name: string;
  ruc: string;
};

type Obligaciones = {
  contribuyente_especial?: boolean;
  /** Número de resolución de contribuyente especial (3 a 13 caracteres). */
  contribuyente_especial_resolucion?: string;
  obligado_contabilidad?: boolean;
  contribuyente_rimpe?: boolean;
  negocio_popular?: boolean;
  /** Número de la resolución que designa agente de retención (solo dígitos). */
  agente_retencion_resolucion?: string;
};

type InvoiceItem = {
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  tarifaIva: number;
  total: number;
};

type InvoiceData = {
  numero: string;
  fechaEmision: string;
  clienteNombre: string;
  clienteIdentificacion: string;
  clienteDireccion?: string;
  subtotal: number;
  descuentoTotal: number;
  ivaTotal: number;
  total: number;
  formaPago?: string;
  /** Bloque <pago>: código SRI del medio y, para ventas a crédito, el plazo. */
  pago?: { formaPago: string; plazo: number | null; unidadTiempo: string | null };
  items: InvoiceItem[];
};

const SRI_ENDPOINTS = {
  pruebas: {
    recepcion:
      'https://celcer.sri.gob.ec/comprobantes-electronicos-ws/RecepcionComprobantesOffline',
    autorizacion:
      'https://celcer.sri.gob.ec/comprobantes-electronicos-ws/AutorizacionComprobantesOffline',
  },
  produccion: {
    recepcion:
      'https://cel.sri.gob.ec/comprobantes-electronicos-ws/RecepcionComprobantesOffline',
    autorizacion:
      'https://cel.sri.gob.ec/comprobantes-electronicos-ws/AutorizacionComprobantesOffline',
  },
} as const;

const xmlEscape = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const formatDateSri = (date: string) => {
  const [year, month, day] = date.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
};

const onlyDigits = (value: string) => value.replace(/\D/g, '');

const modulo11 = (value: string) => {
  let factor = 2;
  let total = 0;

  for (let index = value.length - 1; index >= 0; index -= 1) {
    total += Number(value[index]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }

  const remainder = 11 - (total % 11);
  if (remainder === 11) return 0;
  if (remainder === 10) return 1;
  return remainder;
};

const parseText = (xml: string, tag: string) => {
  const direct = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  if (direct?.[1]) {
    return direct[1].trim();
  }

  const namespaced = new RegExp(`<(?:\\w+:)?${tag}>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'i').exec(xml);
  return namespaced?.[1]?.trim() ?? null;
};

const decodeXml = (value: string) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

/**
 * Mensajes del SRI en formato legible: "35 · ARCHIVO NO CUMPLE ESTRUCTURA XML · <detalle>".
 * La respuesta anida <mensaje> dentro de <mensaje>, por eso se lee por bloques de <identificador>.
 */
export const parseMessages = (xml: string) => {
  const blocks = xml.split(/<identificador>/i).slice(1);
  return blocks.map((block) => {
    const id = decodeXml(block.split(/<\/identificador>/i)[0] ?? '');
    const texto = decodeXml(block.match(/<mensaje>([\s\S]*?)<\/mensaje>/i)?.[1] ?? '');
    const detalle = decodeXml(block.match(/<informacionAdicional>([\s\S]*?)<\/informacionAdicional>/i)?.[1] ?? '');
    const tipo = decodeXml(block.match(/<tipo>([\s\S]*?)<\/tipo>/i)?.[1] ?? '');
    return [id, texto, detalle, tipo && tipo !== 'ERROR' ? `(${tipo})` : ''].filter(Boolean).join(' · ');
  });
};

export const createAccessKey = ({
  fechaEmision,
  ruc,
  ambiente,
  establecimiento,
  puntoEmision,
  secuencial,
  codDoc = '01',
}: {
  fechaEmision: string;
  ruc: string;
  ambiente: SriEnvironment;
  establecimiento: string;
  puntoEmision: string;
  secuencial: string;
  /** Tabla 3 del SRI: 01 factura, 04 nota de crédito, 05 nota de débito, 07 retención. */
  codDoc?: '01' | '03' | '04' | '05' | '06' | '07';
}) => {
  const [year, month, day] = fechaEmision.slice(0, 10).split('-');
  const fecha = `${day}${month}${year}`;
  const ambienteCode = ambiente === 'produccion' ? '2' : '1';
  const serie = `${establecimiento}${puntoEmision}`;
  const codigoNumerico = `${Math.floor(10000000 + Math.random() * 89999999)}`;
  const tipoEmision = '1';
  const raw = `${fecha}${codDoc}${onlyDigits(ruc)}${ambienteCode}${serie}${secuencial}${codigoNumerico}${tipoEmision}`;
  return `${raw}${modulo11(raw)}`;
};

/** Código SRI (tabla 17) para cada tarifa de IVA. */
const IVA_CODIGO_PORCENTAJE: Record<number, string> = {
  0: '0',
  5: '5',
  8: '8',
  12: '2',
  13: '10',
  14: '3',
  15: '4',
};

export const codigoPorcentajeIva = (tarifa: number) => {
  const code = IVA_CODIGO_PORCENTAJE[Number(tarifa)];
  if (!code) {
    throw new Error(`La tarifa de IVA ${tarifa}% no es válida para el SRI.`);
  }
  return code;
};

/** Tabla 24 de la ficha técnica: formas de pago. */
export const codigoFormaPago = (formaPago?: string) => {
  const value = String(formaPago || '').trim().toUpperCase();
  if (/^\d{2}$/.test(value)) return value;
  if (value.startsWith('SIN UTILIZACION')) return '01';
  if (value.includes('TARJETA DE CREDITO')) return '19';
  if (value.includes('TARJETA DE DEBITO')) return '16';
  return '20'; // Otros con utilización del sistema financiero (transferencia, depósito, etc.)
};

/** Tabla 6: tipo de identificación del comprador. */
export const tipoIdentificacionComprador = (identificacion: string) => {
  const id = identificacion.trim();
  if (id === '9999999999999') return '07'; // consumidor final
  if (/^\d{13}$/.test(id)) return '04'; // RUC
  if (/^\d{10}$/.test(id)) return '05'; // cédula
  return '06'; // pasaporte
};

export const leyendaRimpe = (obligaciones: Obligaciones) => {
  if (obligaciones.negocio_popular) return 'CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE';
  if (obligaciones.contribuyente_rimpe) return 'CONTRIBUYENTE RÉGIMEN RIMPE';
  return null;
};

/** Texto apto para el XSD: una línea, sin espacios sobrantes y con longitud máxima. */
const text = (value: unknown, max = 300) =>
  xmlEscape(String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max));

const cents = (value: number) => Math.round((Number(value) || 0) * 100);
const money = (valueCents: number) => (valueCents / 100).toFixed(2);

/**
 * Arma el XML de la factura (esquema factura V1.1.0 del SRI).
 * Los totales se recalculan desde las líneas para que el SRI los encuentre cuadrados.
 */
/**
 * RUC del proveedor del sistema de facturación (Resolución NAC-DGERCGC26-00000027, ficha técnica
 * offline v2.34, Anexo 26): obligatorio desde el 26-sep-2026 en TODO comprobante emitido con un sistema
 * de terceros, como campoAdicional nombre="RUC Proveedor" dentro de <infoAdicional>, último nodo del
 * comprobante en todos los esquemas. ContabFlow es ese proveedor: el RUC sale de SRI_PROVEEDOR_RUC.
 */
export const RUC_PROVEEDOR_CAMPO = 'RUC Proveedor';

export function sriProviderRuc(): string | null {
  const ruc = String(process.env.SRI_PROVEEDOR_RUC ?? '').replace(/\D/g, '');
  return /^\d{13}$/.test(ruc) && ruc.endsWith('001') ? ruc : null;
}

let avisoSinRucProveedor = false;
const infoAdicionalXml = (extra: { nombre: string; valor: string }[] = []) => {
  const ruc = sriProviderRuc();
  if (!ruc) {
    if (!avisoSinRucProveedor && process.env.VERCEL_ENV === 'production') {
      avisoSinRucProveedor = true;
      console.error('[sri] Falta SRI_PROVEEDOR_RUC: los comprobantes salen sin «RUC Proveedor» (Anexo 26, obligatorio desde 26-sep-2026).');
    }
  }
  const campos = [...extra, ...(ruc ? [{ nombre: RUC_PROVEEDOR_CAMPO, valor: ruc }] : [])];
  if (!campos.length) return '';
  return `\n  <infoAdicional>${campos.map((c) => `\n    <campoAdicional nombre="${c.nombre}">${text(c.valor)}</campoAdicional>`).join('')}\n  </infoAdicional>`;
};

export const buildInvoiceXml = ({
  company,
  firma,
  obligaciones,
  invoice,
  accessKey,
}: {
  company: CompanyData;
  firma: FirmaConfig;
  obligaciones: Obligaciones;
  invoice: InvoiceData;
  accessKey: string;
}) => {
  const ambienteCode = firma.ambiente === 'produccion' ? '2' : '1';
  const obligadoContabilidad = obligaciones.obligado_contabilidad ? 'SI' : 'NO';
  const resolucionEspecial = String(obligaciones.contribuyente_especial_resolucion || '').trim();
  const contribuyenteEspecial =
    obligaciones.contribuyente_especial && /^[A-Za-z0-9]{3,13}$/.test(resolucionEspecial)
      ? `\n    <contribuyenteEspecial>${resolucionEspecial}</contribuyenteEspecial>`
      : '';
  const rimpe = leyendaRimpe(obligaciones);

  if (!invoice.items.length) {
    throw new Error('La factura no tiene líneas.');
  }

  const lines = invoice.items.map((item) => {
    const bruto = cents(item.cantidad * item.precioUnitario);
    const base = cents(item.cantidad * item.precioUnitario * (1 - (item.descuento || 0) / 100));
    const descuento = Math.max(bruto - base, 0);
    const tarifa = Number(item.tarifaIva) || 0;
    const iva = Math.round((base * tarifa) / 100);
    return { item, base, descuento, tarifa, iva, codigo: codigoPorcentajeIva(tarifa) };
  });

  if (rimpe && obligaciones.negocio_popular && lines.some((line) => line.tarifa > 0)) {
    throw new Error('Un Negocio Popular RIMPE no cobra IVA: usa tarifa 0% en todas las líneas.');
  }

  const groups = new Map<string, { tarifa: number; base: number; iva: number }>();
  for (const line of lines) {
    const group = groups.get(line.codigo) ?? { tarifa: line.tarifa, base: 0, iva: 0 };
    group.base += line.base;
    group.iva += line.iva;
    groups.set(line.codigo, group);
  }

  const totalSinImpuestos = lines.reduce((sum, line) => sum + line.base, 0);
  const totalDescuento = lines.reduce((sum, line) => sum + line.descuento, 0);
  const totalIva = lines.reduce((sum, line) => sum + line.iva, 0);
  const importeTotal = totalSinImpuestos + totalIva;

  const totalConImpuestos = Array.from(groups.entries())
    .map(
      ([codigo, group]) => `
        <totalImpuesto>
          <codigo>2</codigo>
          <codigoPorcentaje>${codigo}</codigoPorcentaje>
          <baseImponible>${money(group.base)}</baseImponible>
          <tarifa>${group.tarifa.toFixed(2)}</tarifa>
          <valor>${money(group.iva)}</valor>
        </totalImpuesto>`
    )
    .join('');

  const detalles = lines
    .map(
      ({ item, base, descuento, tarifa, iva, codigo }) => `
    <detalle>
      <codigoPrincipal>${text(item.codigo || 'SIN-CODIGO', 25)}</codigoPrincipal>
      <descripcion>${text(item.descripcion)}</descripcion>
      <cantidad>${Number(item.cantidad).toFixed(2)}</cantidad>
      <precioUnitario>${Number(item.precioUnitario).toFixed(2)}</precioUnitario>
      <descuento>${money(descuento)}</descuento>
      <precioTotalSinImpuesto>${money(base)}</precioTotalSinImpuesto>
      <impuestos>
        <impuesto>
          <codigo>2</codigo>
          <codigoPorcentaje>${codigo}</codigoPorcentaje>
          <tarifa>${tarifa.toFixed(2)}</tarifa>
          <baseImponible>${money(base)}</baseImponible>
          <valor>${money(iva)}</valor>
        </impuesto>
      </impuestos>
    </detalle>`
    )
    .join('');

  const secuencial = (invoice.numero.split('-').pop() ?? '').padStart(9, '0');
  const identificacion = String(invoice.clienteIdentificacion || '').trim();

  return `<?xml version="1.0" encoding="UTF-8"?>
<factura id="comprobante" version="1.1.0">
  <infoTributaria>
    <ambiente>${ambienteCode}</ambiente>
    <tipoEmision>1</tipoEmision>
    <razonSocial>${text(company.name)}</razonSocial>
    <nombreComercial>${text(firma.nombre_comercial || company.name)}</nombreComercial>
    <ruc>${onlyDigits(company.ruc)}</ruc>
    <claveAcceso>${accessKey}</claveAcceso>
    <codDoc>01</codDoc>
    <estab>${firma.codigo_establecimiento}</estab>
    <ptoEmi>${firma.punto_emision}</ptoEmi>
    <secuencial>${secuencial}</secuencial>
    <dirMatriz>${text(firma.direccion_matriz)}</dirMatriz>${rimpe ? `\n    <contribuyenteRimpe>${rimpe}</contribuyenteRimpe>` : ''}
  </infoTributaria>
  <infoFactura>
    <fechaEmision>${formatDateSri(invoice.fechaEmision)}</fechaEmision>
    <dirEstablecimiento>${text(firma.direccion_establecimiento)}</dirEstablecimiento>${contribuyenteEspecial}
    <obligadoContabilidad>${obligadoContabilidad}</obligadoContabilidad>
    <tipoIdentificacionComprador>${tipoIdentificacionComprador(identificacion)}</tipoIdentificacionComprador>
    <razonSocialComprador>${text(invoice.clienteNombre)}</razonSocialComprador>
    <identificacionComprador>${text(identificacion, 20)}</identificacionComprador>
    <direccionComprador>${text(invoice.clienteDireccion || 'N/A')}</direccionComprador>
    <totalSinImpuestos>${money(totalSinImpuestos)}</totalSinImpuestos>
    <totalDescuento>${money(totalDescuento)}</totalDescuento>
    <totalConImpuestos>${totalConImpuestos}
    </totalConImpuestos>
    <propina>0.00</propina>
    <importeTotal>${money(importeTotal)}</importeTotal>
    <moneda>DOLAR</moneda>
    <pagos>
      <pago>
        <formaPago>${invoice.pago?.formaPago ?? codigoFormaPago(invoice.formaPago)}</formaPago>
        <total>${money(importeTotal)}</total>${
          invoice.pago?.plazo
            ? `\n        <plazo>${invoice.pago.plazo}</plazo>\n        <unidadTiempo>${invoice.pago.unidadTiempo ?? 'dias'}</unidadTiempo>`
            : ''
        }
      </pago>
    </pagos>
  </infoFactura>
  <detalles>${detalles}
  </detalles>${infoAdicionalXml()}
</factura>`;
};

export type CreditNoteData = {
  numero: string;
  fechaEmision: string;
  clienteNombre: string;
  clienteIdentificacion: string;
  /** Razón de la modificación (máx. 300 caracteres). */
  motivo: string;
  docModificado: { numero: string; fechaEmision: string };
  items: Omit<InvoiceItem, 'total'>[];
};

/** Líneas con base, descuento e IVA en centavos (mismo cálculo que la factura). */
export const computeSriLines = (items: Omit<InvoiceItem, 'total'>[]) =>
  items.map((item) => {
    const bruto = cents(item.cantidad * item.precioUnitario);
    const base = cents(item.cantidad * item.precioUnitario * (1 - (item.descuento || 0) / 100));
    const descuento = Math.max(bruto - base, 0);
    const tarifa = Number(item.tarifaIva) || 0;
    const iva = Math.round((base * tarifa) / 100);
    return { item, base, descuento, tarifa, iva, codigo: codigoPorcentajeIva(tarifa) };
  });

/** Totales de una nota de crédito (en dólares, redondeados como en el XML). */
export const creditNoteTotals = (items: Omit<InvoiceItem, 'total'>[]) => {
  const lines = computeSriLines(items);
  const base = lines.reduce((sum, line) => sum + line.base, 0);
  const iva = lines.reduce((sum, line) => sum + line.iva, 0);
  const descuento = lines.reduce((sum, line) => sum + line.descuento, 0);
  return { subtotal: base / 100, descuentoTotal: descuento / 100, ivaTotal: iva / 100, total: (base + iva) / 100 };
};

/**
 * Arma el XML de la nota de crédito (esquema notaCredito V1.1.0 del SRI) que modifica
 * una factura autorizada. Los totales se recalculan desde las líneas.
 */
export const buildCreditNoteXml = ({
  company,
  firma,
  obligaciones,
  nota,
  accessKey,
}: {
  company: CompanyData;
  firma: FirmaConfig;
  obligaciones: Obligaciones;
  nota: CreditNoteData;
  accessKey: string;
}) => {
  const ambienteCode = firma.ambiente === 'produccion' ? '2' : '1';
  const obligadoContabilidad = obligaciones.obligado_contabilidad ? 'SI' : 'NO';
  const resolucionEspecial = String(obligaciones.contribuyente_especial_resolucion || '').trim();
  const contribuyenteEspecial =
    obligaciones.contribuyente_especial && /^[A-Za-z0-9]{3,13}$/.test(resolucionEspecial)
      ? `\n    <contribuyenteEspecial>${resolucionEspecial}</contribuyenteEspecial>`
      : '';
  const rimpe = leyendaRimpe(obligaciones);

  if (!nota.items.length) throw new Error('La nota de crédito no tiene líneas.');
  if (!/^\d{3}-\d{3}-\d{9}$/.test(nota.docModificado.numero)) {
    throw new Error('La factura que se modifica no tiene un número del SRI válido (001-001-000000001).');
  }
  const motivo = String(nota.motivo || '').trim();
  if (!motivo) throw new Error('Indica la razón de la nota de crédito.');

  const lines = computeSriLines(nota.items);
  const groups = new Map<string, { base: number; iva: number }>();
  for (const line of lines) {
    const group = groups.get(line.codigo) ?? { base: 0, iva: 0 };
    group.base += line.base;
    group.iva += line.iva;
    groups.set(line.codigo, group);
  }
  const totalSinImpuestos = lines.reduce((sum, line) => sum + line.base, 0);
  const totalIva = lines.reduce((sum, line) => sum + line.iva, 0);
  const valorModificacion = totalSinImpuestos + totalIva;

  // En la nota de crédito, totalImpuesto no lleva <tarifa> (a diferencia de la factura).
  const totalConImpuestos = Array.from(groups.entries())
    .map(
      ([codigo, group]) => `
      <totalImpuesto>
        <codigo>2</codigo>
        <codigoPorcentaje>${codigo}</codigoPorcentaje>
        <baseImponible>${money(group.base)}</baseImponible>
        <valor>${money(group.iva)}</valor>
      </totalImpuesto>`
    )
    .join('');

  const detalles = lines
    .map(
      ({ item, base, descuento, tarifa, iva, codigo }) => `
    <detalle>
      <codigoInterno>${text(item.codigo || 'SIN-CODIGO', 25)}</codigoInterno>
      <descripcion>${text(item.descripcion)}</descripcion>
      <cantidad>${Number(item.cantidad).toFixed(2)}</cantidad>
      <precioUnitario>${Number(item.precioUnitario).toFixed(2)}</precioUnitario>
      <descuento>${money(descuento)}</descuento>
      <precioTotalSinImpuesto>${money(base)}</precioTotalSinImpuesto>
      <impuestos>
        <impuesto>
          <codigo>2</codigo>
          <codigoPorcentaje>${codigo}</codigoPorcentaje>
          <tarifa>${tarifa.toFixed(2)}</tarifa>
          <baseImponible>${money(base)}</baseImponible>
          <valor>${money(iva)}</valor>
        </impuesto>
      </impuestos>
    </detalle>`
    )
    .join('');

  const secuencial = (nota.numero.split('-').pop() ?? '').padStart(9, '0');
  const identificacion = String(nota.clienteIdentificacion || '').trim();

  return `<?xml version="1.0" encoding="UTF-8"?>
<notaCredito id="comprobante" version="1.1.0">
  <infoTributaria>
    <ambiente>${ambienteCode}</ambiente>
    <tipoEmision>1</tipoEmision>
    <razonSocial>${text(company.name)}</razonSocial>
    <nombreComercial>${text(firma.nombre_comercial || company.name)}</nombreComercial>
    <ruc>${onlyDigits(company.ruc)}</ruc>
    <claveAcceso>${accessKey}</claveAcceso>
    <codDoc>04</codDoc>
    <estab>${firma.codigo_establecimiento}</estab>
    <ptoEmi>${firma.punto_emision}</ptoEmi>
    <secuencial>${secuencial}</secuencial>
    <dirMatriz>${text(firma.direccion_matriz)}</dirMatriz>${rimpe ? `\n    <contribuyenteRimpe>${rimpe}</contribuyenteRimpe>` : ''}
  </infoTributaria>
  <infoNotaCredito>
    <fechaEmision>${formatDateSri(nota.fechaEmision)}</fechaEmision>
    <dirEstablecimiento>${text(firma.direccion_establecimiento)}</dirEstablecimiento>
    <tipoIdentificacionComprador>${tipoIdentificacionComprador(identificacion)}</tipoIdentificacionComprador>
    <razonSocialComprador>${text(nota.clienteNombre)}</razonSocialComprador>
    <identificacionComprador>${text(identificacion, 20)}</identificacionComprador>${contribuyenteEspecial}
    <obligadoContabilidad>${obligadoContabilidad}</obligadoContabilidad>
    <codDocModificado>01</codDocModificado>
    <numDocModificado>${nota.docModificado.numero}</numDocModificado>
    <fechaEmisionDocSustento>${formatDateSri(nota.docModificado.fechaEmision)}</fechaEmisionDocSustento>
    <totalSinImpuestos>${money(totalSinImpuestos)}</totalSinImpuestos>
    <valorModificacion>${money(valorModificacion)}</valorModificacion>
    <moneda>DOLAR</moneda>
    <totalConImpuestos>${totalConImpuestos}
    </totalConImpuestos>
    <motivo>${text(motivo)}</motivo>
  </infoNotaCredito>
  <detalles>${detalles}
  </detalles>${infoAdicionalXml()}
</notaCredito>`;
};

export type DebitNoteData = {
  numero: string;
  fechaEmision: string;
  clienteNombre: string;
  clienteIdentificacion: string;
  docModificado: { numero: string; fechaEmision: string };
  /** Razones del cargo y su valor sin IVA. */
  motivos: { razon: string; valor: number }[];
  /** Tarifa de IVA aplicada a los motivos. */
  tarifaIva: number;
  pago?: { formaPago: string; plazo: number | null; unidadTiempo: string | null };
};

/** Totales de una nota de débito (en dólares, como en el XML). */
export const debitNoteTotals = (motivos: { valor: number }[], tarifaIva: number) => {
  const base = motivos.reduce((sum, m) => sum + cents(m.valor), 0);
  const iva = Math.round((base * (Number(tarifaIva) || 0)) / 100);
  return { subtotal: base / 100, ivaTotal: iva / 100, total: (base + iva) / 100 };
};

/**
 * Arma el XML de la nota de débito (esquema notaDebito V1.0.0 del SRI) que modifica
 * una factura autorizada: intereses, costos, diferencias de precio o recargos.
 */
export const buildDebitNoteXml = ({
  company,
  firma,
  obligaciones,
  nota,
  accessKey,
}: {
  company: CompanyData;
  firma: FirmaConfig;
  obligaciones: Obligaciones;
  nota: DebitNoteData;
  accessKey: string;
}) => {
  const ambienteCode = firma.ambiente === 'produccion' ? '2' : '1';
  const obligadoContabilidad = obligaciones.obligado_contabilidad ? 'SI' : 'NO';
  const resolucionEspecial = String(obligaciones.contribuyente_especial_resolucion || '').trim();
  const contribuyenteEspecial =
    obligaciones.contribuyente_especial && /^[A-Za-z0-9]{3,13}$/.test(resolucionEspecial)
      ? `\n    <contribuyenteEspecial>${resolucionEspecial}</contribuyenteEspecial>`
      : '';
  const rimpe = leyendaRimpe(obligaciones);

  const motivos = nota.motivos.filter((m) => String(m.razon || '').trim() && cents(m.valor) > 0);
  if (!motivos.length) throw new Error('La nota de débito necesita al menos un motivo con valor.');
  if (!/^\d{3}-\d{3}-\d{9}$/.test(nota.docModificado.numero)) {
    throw new Error('La factura que se modifica no tiene un número del SRI válido (001-001-000000001).');
  }
  const tarifa = Number(nota.tarifaIva) || 0;
  if (rimpe && obligaciones.negocio_popular && tarifa > 0) {
    throw new Error('Un Negocio Popular RIMPE no cobra IVA: usa tarifa 0%.');
  }
  const base = motivos.reduce((sum, m) => sum + cents(m.valor), 0);
  const iva = Math.round((base * tarifa) / 100);
  const total = base + iva;
  const secuencial = (nota.numero.split('-').pop() ?? '').padStart(9, '0');
  const identificacion = String(nota.clienteIdentificacion || '').trim();
  const pago = nota.pago ?? { formaPago: '20', plazo: null, unidadTiempo: null };

  return `<?xml version="1.0" encoding="UTF-8"?>
<notaDebito id="comprobante" version="1.0.0">
  <infoTributaria>
    <ambiente>${ambienteCode}</ambiente>
    <tipoEmision>1</tipoEmision>
    <razonSocial>${text(company.name)}</razonSocial>
    <nombreComercial>${text(firma.nombre_comercial || company.name)}</nombreComercial>
    <ruc>${onlyDigits(company.ruc)}</ruc>
    <claveAcceso>${accessKey}</claveAcceso>
    <codDoc>05</codDoc>
    <estab>${firma.codigo_establecimiento}</estab>
    <ptoEmi>${firma.punto_emision}</ptoEmi>
    <secuencial>${secuencial}</secuencial>
    <dirMatriz>${text(firma.direccion_matriz)}</dirMatriz>${rimpe ? `\n    <contribuyenteRimpe>${rimpe}</contribuyenteRimpe>` : ''}
  </infoTributaria>
  <infoNotaDebito>
    <fechaEmision>${formatDateSri(nota.fechaEmision)}</fechaEmision>
    <dirEstablecimiento>${text(firma.direccion_establecimiento)}</dirEstablecimiento>
    <tipoIdentificacionComprador>${tipoIdentificacionComprador(identificacion)}</tipoIdentificacionComprador>
    <razonSocialComprador>${text(nota.clienteNombre)}</razonSocialComprador>
    <identificacionComprador>${text(identificacion, 20)}</identificacionComprador>${contribuyenteEspecial}
    <obligadoContabilidad>${obligadoContabilidad}</obligadoContabilidad>
    <codDocModificado>01</codDocModificado>
    <numDocModificado>${nota.docModificado.numero}</numDocModificado>
    <fechaEmisionDocSustento>${formatDateSri(nota.docModificado.fechaEmision)}</fechaEmisionDocSustento>
    <totalSinImpuestos>${money(base)}</totalSinImpuestos>
    <impuestos>
      <impuesto>
        <codigo>2</codigo>
        <codigoPorcentaje>${codigoPorcentajeIva(tarifa)}</codigoPorcentaje>
        <tarifa>${tarifa.toFixed(2)}</tarifa>
        <baseImponible>${money(base)}</baseImponible>
        <valor>${money(iva)}</valor>
      </impuesto>
    </impuestos>
    <valorTotal>${money(total)}</valorTotal>
    <pagos>
      <pago>
        <formaPago>${pago.formaPago}</formaPago>
        <total>${money(total)}</total>${pago.plazo ? `\n        <plazo>${pago.plazo}</plazo>\n        <unidadTiempo>${pago.unidadTiempo ?? 'dias'}</unidadTiempo>` : ''}
      </pago>
    </pagos>
  </infoNotaDebito>
  <motivos>${motivos
    .map(
      (m) => `
    <motivo>
      <razon>${text(m.razon)}</razon>
      <valor>${money(cents(m.valor))}</valor>
    </motivo>`
    )
    .join('')}
  </motivos>${infoAdicionalXml()}
</notaDebito>`;
};

export type WithholdingData = {
  numero: string;
  fechaEmision: string;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  parteRelacionada?: boolean;
  docSustento: {
    codSustento: string;
    /** 01 factura, 03 liquidación de compra. */
    codDocSustento?: '01' | '03';
    /** 15 dígitos: 001001000000123. */
    numero: string;
    fechaEmision: string;
    numeroAutorizacion: string;
    totalSinImpuestos: number;
    importeTotal: number;
    /** IVA de la factura del proveedor por tarifa. */
    bases: { tarifa: number; base: number; iva: number }[];
    formaPago: string;
  };
  retenciones: { impuesto: '1' | '2'; codigo: string; baseImponible: number; porcentaje: number; valorRetenido: number }[];
};

/**
 * Arma el XML del comprobante de retención (esquema comprobanteRetencion V2.0.0):
 * un documento sustento (la factura del proveedor) con sus retenciones de renta e IVA.
 */
export const buildWithholdingXml = ({
  company,
  firma,
  obligaciones,
  retencion,
  accessKey,
}: {
  company: CompanyData;
  firma: FirmaConfig;
  obligaciones: Obligaciones;
  retencion: WithholdingData;
  accessKey: string;
}) => {
  const ambienteCode = firma.ambiente === 'produccion' ? '2' : '1';
  const obligadoContabilidad = obligaciones.obligado_contabilidad ? 'SI' : 'NO';
  const resolucionEspecial = String(obligaciones.contribuyente_especial_resolucion || '').trim();
  const contribuyenteEspecial =
    obligaciones.contribuyente_especial && /^[A-Za-z0-9]{3,13}$/.test(resolucionEspecial)
      ? `\n    <contribuyenteEspecial>${resolucionEspecial}</contribuyenteEspecial>`
      : '';
  const resolucionAgente = String(obligaciones.agente_retencion_resolucion || '').trim();
  const agente = /^\d{1,8}$/.test(resolucionAgente) ? `\n    <agenteRetencion>${resolucionAgente}</agenteRetencion>` : '';
  const rimpe = leyendaRimpe(obligaciones);

  const doc = retencion.docSustento;
  if (!/^\d{15}$/.test(doc.numero)) throw new Error('El número de la factura del proveedor debe tener 15 dígitos.');
  if (!/^\d{10,49}$/.test(doc.numeroAutorizacion)) throw new Error('Falta el número de autorización de la factura del proveedor.');
  const lineas = retencion.retenciones.filter((r) => cents(r.baseImponible) > 0);
  if (!lineas.length) throw new Error('El comprobante de retención necesita al menos una retención.');

  const identificacion = onlyDigits(retencion.proveedorIdentificacion);
  const tipoId = identificacion.length === 13 ? '04' : identificacion.length === 10 ? '05' : '';
  if (!tipoId) throw new Error('El proveedor necesita RUC (13 dígitos) o cédula (10 dígitos).');
  const [anio, mes] = retencion.fechaEmision.slice(0, 10).split('-');
  const secuencial = (retencion.numero.split('-').pop() ?? '').padStart(9, '0');

  return `<?xml version="1.0" encoding="UTF-8"?>
<comprobanteRetencion id="comprobante" version="2.0.0">
  <infoTributaria>
    <ambiente>${ambienteCode}</ambiente>
    <tipoEmision>1</tipoEmision>
    <razonSocial>${text(company.name)}</razonSocial>
    <nombreComercial>${text(firma.nombre_comercial || company.name)}</nombreComercial>
    <ruc>${onlyDigits(company.ruc)}</ruc>
    <claveAcceso>${accessKey}</claveAcceso>
    <codDoc>07</codDoc>
    <estab>${firma.codigo_establecimiento}</estab>
    <ptoEmi>${firma.punto_emision}</ptoEmi>
    <secuencial>${secuencial}</secuencial>
    <dirMatriz>${text(firma.direccion_matriz)}</dirMatriz>${agente}${rimpe ? `\n    <contribuyenteRimpe>${rimpe}</contribuyenteRimpe>` : ''}
  </infoTributaria>
  <infoCompRetencion>
    <fechaEmision>${formatDateSri(retencion.fechaEmision)}</fechaEmision>
    <dirEstablecimiento>${text(firma.direccion_establecimiento)}</dirEstablecimiento>${contribuyenteEspecial}
    <obligadoContabilidad>${obligadoContabilidad}</obligadoContabilidad>
    <tipoIdentificacionSujetoRetenido>${tipoId}</tipoIdentificacionSujetoRetenido>
    <parteRel>${retencion.parteRelacionada ? 'SI' : 'NO'}</parteRel>
    <razonSocialSujetoRetenido>${text(retencion.proveedorNombre)}</razonSocialSujetoRetenido>
    <identificacionSujetoRetenido>${identificacion}</identificacionSujetoRetenido>
    <periodoFiscal>${mes}/${anio}</periodoFiscal>
  </infoCompRetencion>
  <docsSustento>
    <docSustento>
      <codSustento>${doc.codSustento}</codSustento>
      <codDocSustento>${doc.codDocSustento ?? '01'}</codDocSustento>
      <numDocSustento>${doc.numero}</numDocSustento>
      <fechaEmisionDocSustento>${formatDateSri(doc.fechaEmision)}</fechaEmisionDocSustento>
      <numAutDocSustento>${doc.numeroAutorizacion}</numAutDocSustento>
      <pagoLocExt>01</pagoLocExt>
      <totalSinImpuestos>${money(cents(doc.totalSinImpuestos))}</totalSinImpuestos>
      <importeTotal>${money(cents(doc.importeTotal))}</importeTotal>
      <impuestosDocSustento>${doc.bases
        .map(
          (b) => `
        <impuestoDocSustento>
          <codImpuestoDocSustento>2</codImpuestoDocSustento>
          <codigoPorcentaje>${codigoPorcentajeIva(b.tarifa)}</codigoPorcentaje>
          <baseImponible>${money(cents(b.base))}</baseImponible>
          <tarifa>${Number(b.tarifa).toFixed(2)}</tarifa>
          <valorImpuesto>${money(cents(b.iva))}</valorImpuesto>
        </impuestoDocSustento>`
        )
        .join('')}
      </impuestosDocSustento>
      <retenciones>${lineas
        .map(
          (r) => `
        <retencion>
          <codigo>${r.impuesto}</codigo>
          <codigoRetencion>${text(r.codigo, 5)}</codigoRetencion>
          <baseImponible>${money(cents(r.baseImponible))}</baseImponible>
          <porcentajeRetener>${Number(r.porcentaje).toFixed(2)}</porcentajeRetener>
          <valorRetenido>${money(cents(r.valorRetenido))}</valorRetenido>
        </retencion>`
        )
        .join('')}
      </retenciones>
      <pagos>
        <pago>
          <formaPago>${codigoFormaPago(doc.formaPago)}</formaPago>
          <total>${money(cents(doc.importeTotal))}</total>
        </pago>
      </pagos>
    </docSustento>
  </docsSustento>${infoAdicionalXml()}
</comprobanteRetencion>`;
};

export type DeliveryGuideData = {
  numero: string;
  dirPartida: string;
  transportista: { razonSocial: string; tipoIdentificacion: string; identificacion: string; placa: string };
  acompanante?: { nombre: string; identificacion: string } | null;
  /** AAAA-MM-DD; la fecha de inicio es también la de la clave de acceso. */
  fechaIniTransporte: string;
  fechaFinTransporte: string;
  destinatario: {
    identificacion: string;
    razonSocial: string;
    direccion: string;
    motivoTraslado: string;
    ruta?: string;
    codEstabDestino?: string;
    docSustento?: { numero: string; numeroAutorizacion: string; fechaEmision: string } | null;
    detalles: { codigo?: string; descripcion: string; cantidad: number }[];
  };
};

/**
 * Razón social que va en <razonSocial> de todo comprobante: la de Configuración fiscal.
 * `company.name` no sirve: es el nombre con que se ve la empresa en la app (el comercial, si tiene).
 */
export const razonSocialEmisor = (company: Record<string, any>, firma: Record<string, any>): string =>
  [firma.razon_social, company.legalName, company.name].map((x) => String(x ?? '').trim()).find(Boolean) ?? '';

/** Tabla 6: tipo de identificación (RUC, cédula o pasaporte). */
export const tipoIdentificacionPersona = (identificacion: string) => {
  const id = String(identificacion || '').trim();
  if (/^\d{13}$/.test(id)) return '04';
  if (/^\d{10}$/.test(id)) return '05';
  return '06';
};

/**
 * Arma el XML de la guía de remisión (esquema guiaRemision V1.1.0): traslado de mercadería
 * con su transportista y un destinatario, opcionalmente sustentado en una factura.
 */
export const buildDeliveryGuideXml = ({
  company,
  firma,
  obligaciones,
  guia,
  accessKey,
}: {
  company: CompanyData;
  firma: FirmaConfig;
  obligaciones: Obligaciones;
  guia: DeliveryGuideData;
  accessKey: string;
}) => {
  const ambienteCode = firma.ambiente === 'produccion' ? '2' : '1';
  const obligadoContabilidad = obligaciones.obligado_contabilidad ? 'SI' : 'NO';
  const resolucionEspecial = String(obligaciones.contribuyente_especial_resolucion || '').trim();
  const contribuyenteEspecial =
    obligaciones.contribuyente_especial && /^[A-Za-z0-9]{3,13}$/.test(resolucionEspecial)
      ? `\n    <contribuyenteEspecial>${resolucionEspecial}</contribuyenteEspecial>`
      : '';
  const resolucionAgente = String(obligaciones.agente_retencion_resolucion || '').trim();
  const agente = /^\d{1,8}$/.test(resolucionAgente) ? `\n    <agenteRetencion>${resolucionAgente}</agenteRetencion>` : '';
  const rimpe = leyendaRimpe(obligaciones);

  const d = guia.destinatario;
  const detalles = d.detalles.filter((x) => String(x.descripcion || '').trim() && Number(x.cantidad) > 0);
  if (!detalles.length) throw new Error('La guía de remisión necesita al menos un producto con cantidad.');
  if (guia.fechaFinTransporte < guia.fechaIniTransporte) throw new Error('La fecha de fin del transporte es anterior a la de inicio.');
  const sustento = d.docSustento;
  if (sustento && !/^\d{3}-\d{3}-\d{9}$/.test(sustento.numero)) {
    throw new Error('La factura que sustenta la guía no tiene un número del SRI válido (001-001-000000001).');
  }
  const secuencial = (guia.numero.split('-').pop() ?? '').padStart(9, '0');
  const t = guia.transportista;

  return `<?xml version="1.0" encoding="UTF-8"?>
<guiaRemision id="comprobante" version="1.1.0">
  <infoTributaria>
    <ambiente>${ambienteCode}</ambiente>
    <tipoEmision>1</tipoEmision>
    <razonSocial>${text(company.name)}</razonSocial>
    <nombreComercial>${text(firma.nombre_comercial || company.name)}</nombreComercial>
    <ruc>${onlyDigits(company.ruc)}</ruc>
    <claveAcceso>${accessKey}</claveAcceso>
    <codDoc>06</codDoc>
    <estab>${firma.codigo_establecimiento}</estab>
    <ptoEmi>${firma.punto_emision}</ptoEmi>
    <secuencial>${secuencial}</secuencial>
    <dirMatriz>${text(firma.direccion_matriz)}</dirMatriz>${agente}${rimpe ? `\n    <contribuyenteRimpe>${rimpe}</contribuyenteRimpe>` : ''}
  </infoTributaria>
  <infoGuiaRemision>
    <dirEstablecimiento>${text(firma.direccion_establecimiento)}</dirEstablecimiento>
    <dirPartida>${text(guia.dirPartida)}</dirPartida>
    <razonSocialTransportista>${text(t.razonSocial)}</razonSocialTransportista>
    <tipoIdentificacionTransportista>${t.tipoIdentificacion}</tipoIdentificacionTransportista>
    <rucTransportista>${text(t.identificacion, 20)}</rucTransportista>
    <obligadoContabilidad>${obligadoContabilidad}</obligadoContabilidad>${contribuyenteEspecial}
    <fechaIniTransporte>${formatDateSri(guia.fechaIniTransporte)}</fechaIniTransporte>
    <fechaFinTransporte>${formatDateSri(guia.fechaFinTransporte)}</fechaFinTransporte>
    <placa>${text(t.placa, 20)}</placa>
  </infoGuiaRemision>
  <destinatarios>
    <destinatario>
      <identificacionDestinatario>${text(d.identificacion, 20)}</identificacionDestinatario>
      <razonSocialDestinatario>${text(d.razonSocial)}</razonSocialDestinatario>
      <dirDestinatario>${text(d.direccion)}</dirDestinatario>
      <motivoTraslado>${text(d.motivoTraslado)}</motivoTraslado>${
        d.codEstabDestino ? `\n      <codEstabDestino>${d.codEstabDestino}</codEstabDestino>` : ''
      }${d.ruta ? `\n      <ruta>${text(d.ruta)}</ruta>` : ''}${
        sustento
          ? `
      <codDocSustento>01</codDocSustento>
      <numDocSustento>${sustento.numero}</numDocSustento>
      <numAutDocSustento>${onlyDigits(sustento.numeroAutorizacion)}</numAutDocSustento>
      <fechaEmisionDocSustento>${formatDateSri(sustento.fechaEmision)}</fechaEmisionDocSustento>`
          : ''
      }
      <detalles>${detalles
        .map(
          (x) => `
        <detalle>${x.codigo ? `\n          <codigoInterno>${text(x.codigo, 25)}</codigoInterno>` : ''}
          <descripcion>${text(x.descripcion)}</descripcion>
          <cantidad>${Number(x.cantidad).toFixed(2)}</cantidad>
        </detalle>`
        )
        .join('')}
      </detalles>
    </destinatario>
  </destinatarios>${infoAdicionalXml(
    guia.acompanante ? [{ nombre: ACOMPANANTE_CAMPO, valor: `${guia.acompanante.nombre} - ${guia.acompanante.identificacion}` }] : []
  )}
</guiaRemision>`;
};

export type PurchaseSettlementData = {
  numero: string;
  fechaEmision: string;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  proveedorDireccion?: string;
  items: Omit<InvoiceItem, 'total'>[];
  /** Código SRI de forma de pago (tabla 24). */
  formaPago: string;
};

/** Cantidad o precio con hasta 6 decimales (mínimo 2), sin ceros sobrantes. */
const decimal6 = (value: number) => {
  const fixed = (Math.round(Number(value) * 1e6) / 1e6).toFixed(6).replace(/0+$/, '');
  const [entero, dec = ''] = fixed.split('.');
  return `${entero}.${dec.padEnd(2, '0')}`;
};

/** Tipo de identificación del proveedor en la liquidación (04 RUC, 05 cédula, 06 pasaporte). */
export const tipoIdentificacionProveedor = (identificacion: string) => {
  const id = String(identificacion || '').trim();
  if (/^\d{13}$/.test(id)) return '04';
  if (/^\d{10}$/.test(id)) return '05';
  return '06';
};

/** Totales de una liquidación de compra (en dólares, redondeados como en el XML). */
export const purchaseSettlementTotals = (items: Omit<InvoiceItem, 'total'>[]) => creditNoteTotals(items);

/**
 * Arma el XML de la liquidación de compra de bienes y prestación de servicios
 * (esquema liquidacionCompra V1.1.0): la emite el comprador cuando el vendedor no puede facturar.
 */
export const buildPurchaseSettlementXml = ({
  company,
  firma,
  obligaciones,
  liquidacion,
  accessKey,
}: {
  company: CompanyData;
  firma: FirmaConfig;
  obligaciones: Obligaciones;
  liquidacion: PurchaseSettlementData;
  accessKey: string;
}) => {
  const ambienteCode = firma.ambiente === 'produccion' ? '2' : '1';
  const obligadoContabilidad = obligaciones.obligado_contabilidad ? 'SI' : 'NO';
  const resolucionEspecial = String(obligaciones.contribuyente_especial_resolucion || '').trim();
  const contribuyenteEspecial =
    obligaciones.contribuyente_especial && /^[A-Za-z0-9]{3,13}$/.test(resolucionEspecial)
      ? `\n    <contribuyenteEspecial>${resolucionEspecial}</contribuyenteEspecial>`
      : '';
  const resolucionAgente = String(obligaciones.agente_retencion_resolucion || '').trim();
  const agente = /^\d{1,8}$/.test(resolucionAgente) ? `\n    <agenteRetencion>${resolucionAgente}</agenteRetencion>` : '';
  const rimpe = leyendaRimpe(obligaciones);

  if (!liquidacion.items.length) throw new Error('La liquidación de compra no tiene líneas.');
  const identificacion = String(liquidacion.proveedorIdentificacion || '').trim();
  if (!identificacion) throw new Error('El proveedor necesita cédula, RUC o pasaporte.');

  const lines = computeSriLines(liquidacion.items);
  const groups = new Map<string, { tarifa: number; base: number; iva: number }>();
  for (const line of lines) {
    const group = groups.get(line.codigo) ?? { tarifa: line.tarifa, base: 0, iva: 0 };
    group.base += line.base;
    group.iva += line.iva;
    groups.set(line.codigo, group);
  }
  const totalSinImpuestos = lines.reduce((sum, line) => sum + line.base, 0);
  const totalDescuento = lines.reduce((sum, line) => sum + line.descuento, 0);
  const totalIva = lines.reduce((sum, line) => sum + line.iva, 0);
  const importeTotal = totalSinImpuestos + totalIva;
  const secuencial = (liquidacion.numero.split('-').pop() ?? '').padStart(9, '0');
  const direccion = String(liquidacion.proveedorDireccion || '').trim();

  return `<?xml version="1.0" encoding="UTF-8"?>
<liquidacionCompra id="comprobante" version="1.1.0">
  <infoTributaria>
    <ambiente>${ambienteCode}</ambiente>
    <tipoEmision>1</tipoEmision>
    <razonSocial>${text(company.name)}</razonSocial>
    <nombreComercial>${text(firma.nombre_comercial || company.name)}</nombreComercial>
    <ruc>${onlyDigits(company.ruc)}</ruc>
    <claveAcceso>${accessKey}</claveAcceso>
    <codDoc>03</codDoc>
    <estab>${firma.codigo_establecimiento}</estab>
    <ptoEmi>${firma.punto_emision}</ptoEmi>
    <secuencial>${secuencial}</secuencial>
    <dirMatriz>${text(firma.direccion_matriz)}</dirMatriz>${agente}${rimpe ? `\n    <contribuyenteRimpe>${rimpe}</contribuyenteRimpe>` : ''}
  </infoTributaria>
  <infoLiquidacionCompra>
    <fechaEmision>${formatDateSri(liquidacion.fechaEmision)}</fechaEmision>
    <dirEstablecimiento>${text(firma.direccion_establecimiento)}</dirEstablecimiento>${contribuyenteEspecial}
    <obligadoContabilidad>${obligadoContabilidad}</obligadoContabilidad>
    <tipoIdentificacionProveedor>${tipoIdentificacionProveedor(identificacion)}</tipoIdentificacionProveedor>
    <razonSocialProveedor>${text(liquidacion.proveedorNombre)}</razonSocialProveedor>
    <identificacionProveedor>${text(identificacion, 20)}</identificacionProveedor>${
      direccion ? `\n    <direccionProveedor>${text(direccion)}</direccionProveedor>` : ''
    }
    <totalSinImpuestos>${money(totalSinImpuestos)}</totalSinImpuestos>
    <totalDescuento>${money(totalDescuento)}</totalDescuento>
    <totalConImpuestos>${Array.from(groups.entries())
      .map(
        ([codigo, group]) => `
      <totalImpuesto>
        <codigo>2</codigo>
        <codigoPorcentaje>${codigo}</codigoPorcentaje>
        <baseImponible>${money(group.base)}</baseImponible>
        <tarifa>${group.tarifa.toFixed(2)}</tarifa>
        <valor>${money(group.iva)}</valor>
      </totalImpuesto>`
      )
      .join('')}
    </totalConImpuestos>
    <importeTotal>${money(importeTotal)}</importeTotal>
    <moneda>DOLAR</moneda>
    <pagos>
      <pago>
        <formaPago>${liquidacion.formaPago}</formaPago>
        <total>${money(importeTotal)}</total>
      </pago>
    </pagos>
  </infoLiquidacionCompra>
  <detalles>${lines
    .map(
      ({ item, base, descuento, tarifa, iva, codigo }) => `
    <detalle>
      <codigoPrincipal>${text(item.codigo || 'SIN-CODIGO', 25)}</codigoPrincipal>
      <descripcion>${text(item.descripcion)}</descripcion>
      <cantidad>${decimal6(item.cantidad)}</cantidad>
      <precioUnitario>${decimal6(item.precioUnitario)}</precioUnitario>
      <descuento>${money(descuento)}</descuento>
      <precioTotalSinImpuesto>${money(base)}</precioTotalSinImpuesto>
      <impuestos>
        <impuesto>
          <codigo>2</codigo>
          <codigoPorcentaje>${codigo}</codigoPorcentaje>
          <tarifa>${tarifa.toFixed(2)}</tarifa>
          <baseImponible>${money(base)}</baseImponible>
          <valor>${money(iva)}</valor>
        </impuesto>
      </impuestos>
    </detalle>`
    )
    .join('')}
  </detalles>${infoAdicionalXml()}
</liquidacionCompra>`;
};

/**
 * Firma la factura con XAdES-BES (enveloped, RSA-SHA1, C14N), según la ficha técnica
 * de comprobantes electrónicos del SRI. Usa ec-sri-invoice-signer, que canonicaliza con
 * xml-crypto e incluye SignedProperties, KeyInfo y la referencia al comprobante.
 *
 * Recibe el .p12 ya cargado en memoria: nunca se descarga desde una URL arbitraria.
 */
export const signXml = ({
  xml,
  p12,
  password,
  tipo = 'factura',
}: {
  xml: string;
  p12: Buffer;
  password: string;
  tipo?: 'factura' | 'notaCredito' | 'notaDebito' | 'retencion' | 'guiaRemision' | 'liquidacionCompra';
}) => {
  try {
    const sign =
      tipo === 'notaCredito'
        ? signCreditNoteXml
        : tipo === 'notaDebito'
          ? signDebitNoteXml
          : tipo === 'retencion'
            ? signWithholdingCertificateXml
            : tipo === 'guiaRemision'
              ? signDeliveryGuideXml
              : tipo === 'liquidacionCompra'
                ? (doc: string, p12Data: Buffer, options?: { pkcs12Password?: string }) =>
                    signDocumentXml(doc, p12Data, 'liquidacionCompra', options)
                : signInvoiceXml;
    return sign(xml, p12, { pkcs12Password: password });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (error instanceof UnsuportedPkcs12Error || /pkcs#?12|mac could not be verified|invalid password/i.test(message)) {
      throw new Error('No se pudo leer el certificado digital. Verifica la contraseña o vuelve a cargar el archivo .p12.');
    }
    if (error instanceof XmlFormatError) {
      throw new Error(
        `El XML ${
          {
            factura: 'de la factura',
            notaCredito: 'de la nota de crédito',
            notaDebito: 'de la nota de débito',
            retencion: 'del comprobante de retención',
            guiaRemision: 'de la guía de remisión',
            liquidacionCompra: 'de la liquidación de compra',
          }[tipo]
        } no tiene un formato válido para firmarse.`
      );
    }
    throw error;
  }
};

const sendToSriReal = async ({
  signedXml,
  accessKey,
  environment,
}: {
  signedXml: string;
  accessKey: string;
  environment: SriEnvironment;
}) => {
  const endpoints = SRI_ENDPOINTS[environment];
  const encodedXml = Buffer.from(signedXml, 'utf8').toString('base64');

  const recepcionEnvelope = `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="http://ec.gob.sri.ws.recepcion">
  <soapenv:Body>
    <ec:validarComprobante>
      <xml>${encodedXml}</xml>
    </ec:validarComprobante>
  </soapenv:Body>
</soapenv:Envelope>`;

  let recepcionResponse: Response;
  try {
    recepcionResponse = await fetch(endpoints.recepcion, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: '',
      },
      body: recepcionEnvelope,
      signal: AbortSignal.timeout(25000),
    });
  } catch (error) {
    const causa = error instanceof Error ? `${error.message}${error.cause ? ` (${String((error.cause as Error).message ?? error.cause)})` : ''}` : String(error);
    return {
      ok: false as const,
      estado: 'SIN_CONEXION',
      mensajes: [`No se pudo conectar con el SRI (${endpoints.recepcion}): ${causa}`],
      rawRecepcion: '',
    };
  }

  const recepcionXml = await recepcionResponse.text();
  const recepcionEstado = parseText(recepcionXml, 'estado');
  const recepcionMensajes = parseMessages(recepcionXml);

  // 43 = CLAVE ACCESO REGISTRADA: el SRI ya lo había recibido antes; solo falta consultar.
  const yaRecibido = recepcionMensajes.some((mensaje) => mensaje.startsWith('43 '));

  if (recepcionEstado !== 'RECIBIDA' && !yaRecibido) {
    return {
      ok: false as const,
      estado: recepcionEstado ?? 'ERROR',
      mensajes: recepcionMensajes,
      rawRecepcion: recepcionXml,
    };
  }

  const autorizacion = await consultarAutorizacion({ accessKey, environment });
  return { ...autorizacion, rawRecepcion: recepcionXml };
};

type SendToSriFn = typeof sendToSriReal;
let sendOverride: SendToSriFn | null = null;

/** Solo para pruebas: reemplaza el envío al SRI. null restaura el real. */
export function setSriSendForTests(fn: SendToSriFn | null) {
  sendOverride = fn;
}

/** Envía el comprobante firmado al SRI (recepción y autorización). */
export const sendToSri: SendToSriFn = (args) =>
  (sendOverride ?? (isBrowserE2E() ? (async (a: Parameters<SendToSriFn>[0]) => fakeSriAuthorization(a) as any) : sendToSriReal))(args);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Consulta la autorización de una clave de acceso. Justo después de la recepción el SRI
 * suele responder sin comprobantes (en proceso): se reintenta unos segundos.
 */
export const consultarAutorizacion = async ({
  accessKey,
  environment,
  intentos = 4,
  esperaMs = 2000,
}: {
  accessKey: string;
  environment: SriEnvironment;
  intentos?: number;
  esperaMs?: number;
}) => {
  const endpoints = SRI_ENDPOINTS[environment];
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="http://ec.gob.sri.ws.autorizacion">
  <soapenv:Body>
    <ec:autorizacionComprobante>
      <claveAccesoComprobante>${accessKey}</claveAccesoComprobante>
    </ec:autorizacionComprobante>
  </soapenv:Body>
</soapenv:Envelope>`;

  let authorizationXml = '';
  for (let intento = 1; intento <= intentos; intento += 1) {
    const response = await fetch(endpoints.autorizacion, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '' },
      body: envelope,
    });
    authorizationXml = await response.text();
    const estado = parseText(authorizationXml, 'estado');
    if (estado && estado !== 'EN PROCESO') break;
    if (intento < intentos) await sleep(esperaMs);
  }

  const authorizationState = parseText(authorizationXml, 'estado');
  return {
    xmlAutorizado: authorizationState === 'AUTORIZADO' ? buildAuthorizedXml(authorizationXml) : null,
    ok: authorizationState === 'AUTORIZADO',
    estado: authorizationState ?? 'PENDIENTE',
    mensajes: parseMessages(authorizationXml),
    numeroAutorizacion: parseText(authorizationXml, 'numeroAutorizacion'),
    fechaAutorizacion: parseText(authorizationXml, 'fechaAutorizacion'),
    rawAutorizacion: authorizationXml,
  };
};

/**
 * XML autorizado que se entrega al cliente: <autorizacion> con estado, número y
 * fecha de autorización, ambiente y el comprobante firmado en CDATA (formato del SRI).
 */
export const buildAuthorizedXml = (authorizationResponse: string) => {
  const bloque = authorizationResponse.match(/<autorizacion>([\s\S]*?)<\/autorizacion>/i)?.[1];
  if (!bloque) return null;
  const crudo = bloque.match(/<comprobante>([\s\S]*?)<\/comprobante>/i)?.[1]?.trim() ?? '';
  const comprobante = crudo.startsWith('<![CDATA[')
    ? crudo.slice(9, crudo.lastIndexOf(']]>'))
    : decodeXml(crudo);
  if (!comprobante) return null;
  const campo = (tag: string) => decodeXml(bloque.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'))?.[1] ?? '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<autorizacion>
  <estado>${xmlEscape(campo('estado'))}</estado>
  <numeroAutorizacion>${xmlEscape(campo('numeroAutorizacion'))}</numeroAutorizacion>
  <fechaAutorizacion>${xmlEscape(campo('fechaAutorizacion'))}</fechaAutorizacion>
  <ambiente>${xmlEscape(campo('ambiente'))}</ambiente>
  <comprobante><![CDATA[${comprobante.replace(/]]>/g, ']]]]><![CDATA[>')}]]></comprobante>
</autorizacion>`;
};
