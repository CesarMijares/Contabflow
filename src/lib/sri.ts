import forge from 'node-forge';

type SriEnvironment = 'pruebas' | 'produccion';

type FirmaConfig = {
  certificado_url: string;
  certificado_password: string;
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
  obligado_contabilidad?: boolean;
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

const parseMessages = (xml: string) =>
  Array.from(xml.matchAll(/<mensaje>([\s\S]*?)<\/mensaje>/gi)).map((match) => match[1].trim());

export const createAccessKey = ({
  fechaEmision,
  ruc,
  ambiente,
  establecimiento,
  puntoEmision,
  secuencial,
}: {
  fechaEmision: string;
  ruc: string;
  ambiente: SriEnvironment;
  establecimiento: string;
  puntoEmision: string;
  secuencial: string;
}) => {
  const [year, month, day] = fechaEmision.slice(0, 10).split('-');
  const fecha = `${day}${month}${year}`;
  const codDoc = '01';
  const ambienteCode = ambiente === 'produccion' ? '2' : '1';
  const serie = `${establecimiento}${puntoEmision}`;
  const codigoNumerico = `${Math.floor(10000000 + Math.random() * 89999999)}`;
  const tipoEmision = '1';
  const raw = `${fecha}${codDoc}${onlyDigits(ruc)}${ambienteCode}${serie}${secuencial}${codigoNumerico}${tipoEmision}`;
  return `${raw}${modulo11(raw)}`;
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
  const contribuyenteEspecial = obligaciones.contribuyente_especial ? '<contribuyenteEspecial>SI</contribuyenteEspecial>' : '';

  const totalSinImpuestos = invoice.subtotal.toFixed(2);
  const totalDescuento = invoice.descuentoTotal.toFixed(2);
  const totalConImpuestos = invoice.ivaTotal > 0
    ? `
      <totalConImpuestos>
        <totalImpuesto>
          <codigo>2</codigo>
          <codigoPorcentaje>${invoice.items.some((item) => item.tarifaIva === 15) ? '4' : '0'}</codigoPorcentaje>
          <baseImponible>${invoice.subtotal.toFixed(2)}</baseImponible>
          <valor>${invoice.ivaTotal.toFixed(2)}</valor>
        </totalImpuesto>
      </totalConImpuestos>`
    : '<totalConImpuestos />';

  const detalles = invoice.items
    .map((item) => {
      const base = item.cantidad * item.precioUnitario;
      const discountAmount = base * (item.descuento / 100);
      const subtotal = base - discountAmount;
      const ivaValue = subtotal * (item.tarifaIva / 100);
      const codigoPorcentaje =
        item.tarifaIva === 15 ? '4' : item.tarifaIva === 0 ? '0' : '6';

      return `
        <detalle>
          <codigoPrincipal>${xmlEscape(item.codigo || 'SIN-CODIGO')}</codigoPrincipal>
          <descripcion>${xmlEscape(item.descripcion)}</descripcion>
          <cantidad>${item.cantidad.toFixed(2)}</cantidad>
          <precioUnitario>${item.precioUnitario.toFixed(2)}</precioUnitario>
          <descuento>${discountAmount.toFixed(2)}</descuento>
          <precioTotalSinImpuesto>${subtotal.toFixed(2)}</precioTotalSinImpuesto>
          <impuestos>
            <impuesto>
              <codigo>2</codigo>
              <codigoPorcentaje>${codigoPorcentaje}</codigoPorcentaje>
              <tarifa>${item.tarifaIva.toFixed(2)}</tarifa>
              <baseImponible>${subtotal.toFixed(2)}</baseImponible>
              <valor>${ivaValue.toFixed(2)}</valor>
            </impuesto>
          </impuestos>
        </detalle>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<factura id="comprobante" version="1.1.0">
  <infoTributaria>
    <ambiente>${ambienteCode}</ambiente>
    <tipoEmision>1</tipoEmision>
    <razonSocial>${xmlEscape(company.name)}</razonSocial>
    <nombreComercial>${xmlEscape(firma.nombre_comercial || company.name)}</nombreComercial>
    <ruc>${onlyDigits(company.ruc)}</ruc>
    <claveAcceso>${accessKey}</claveAcceso>
    <codDoc>01</codDoc>
    <estab>${firma.codigo_establecimiento}</estab>
    <ptoEmi>${firma.punto_emision}</ptoEmi>
    <secuencial>${invoice.numero.split('-').pop() ?? '000000001'}</secuencial>
    <dirMatriz>${xmlEscape(firma.direccion_matriz)}</dirMatriz>
  </infoTributaria>
  <infoFactura>
    <fechaEmision>${formatDateSri(invoice.fechaEmision)}</fechaEmision>
    <dirEstablecimiento>${xmlEscape(firma.direccion_establecimiento)}</dirEstablecimiento>
    ${contribuyenteEspecial}
    <obligadoContabilidad>${obligadoContabilidad}</obligadoContabilidad>
    <tipoIdentificacionComprador>${invoice.clienteIdentificacion.length === 13 ? '04' : '05'}</tipoIdentificacionComprador>
    <razonSocialComprador>${xmlEscape(invoice.clienteNombre)}</razonSocialComprador>
    <identificacionComprador>${xmlEscape(invoice.clienteIdentificacion)}</identificacionComprador>
    <direccionComprador>${xmlEscape(invoice.clienteDireccion || 'N/A')}</direccionComprador>
    <totalSinImpuestos>${totalSinImpuestos}</totalSinImpuestos>
    <totalDescuento>${totalDescuento}</totalDescuento>
    ${totalConImpuestos}
    <propina>0.00</propina>
    <importeTotal>${invoice.total.toFixed(2)}</importeTotal>
    <moneda>DOLAR</moneda>
  </infoFactura>
  <detalles>${detalles}
  </detalles>
</factura>`;
};

export const signXml = async ({
  xml,
  certificadoUrl,
  password,
}: {
  xml: string;
  certificadoUrl: string;
  password: string;
}) => {
  const response = await fetch(certificadoUrl);
  const certificateBuffer = Buffer.from(await response.arrayBuffer());
  const p12Base64 = certificateBuffer.toString('base64');
  const p12Der = forge.util.decode64(p12Base64);
  const p12Asn1 = forge.asn1.fromDer(p12Der);
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);

  const keyBags = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag });
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag });
  const privateKey = keyBags[forge.pki.oids.pkcs8ShroudedKeyBag]?.[0]?.key;
  const cert = certBags[forge.pki.oids.certBag]?.[0]?.cert;

  if (!privateKey || !cert) {
    throw new Error('No se pudo leer el certificado digital. Verifica la contraseña.');
  }

  const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const certBase64 = forge.util.encode64(certDer);
  const md = forge.md.sha1.create();
  md.update(xml, 'utf8');
  const docHash = forge.util.encode64(md.digest().getBytes());
  const signature = privateKey.sign(md);
  const signatureBase64 = forge.util.encode64(signature);

  return xml.replace(
    '</factura>',
    `<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
      <ds:SignedInfo>
        <ds:CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>
        <ds:SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>
        <ds:Reference URI="">
          <ds:DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/>
          <ds:DigestValue>${docHash}</ds:DigestValue>
        </ds:Reference>
      </ds:SignedInfo>
      <ds:SignatureValue>${signatureBase64}</ds:SignatureValue>
      <ds:KeyInfo>
        <ds:X509Data>
          <ds:X509Certificate>${certBase64}</ds:X509Certificate>
        </ds:X509Data>
      </ds:KeyInfo>
    </ds:Signature>
  </factura>`
  );
};

export const sendToSri = async ({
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

  const recepcionResponse = await fetch(endpoints.recepcion, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: '',
    },
    body: recepcionEnvelope,
  });

  const recepcionXml = await recepcionResponse.text();
  const recepcionEstado = parseText(recepcionXml, 'estado');
  const recepcionMensajes = parseMessages(recepcionXml);

  if (recepcionEstado !== 'RECIBIDA') {
    return {
      ok: false as const,
      estado: recepcionEstado ?? 'ERROR',
      mensajes: recepcionMensajes,
      rawRecepcion: recepcionXml,
    };
  }

  const autorizacionEnvelope = `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="http://ec.gob.sri.ws.autorizacion">
  <soapenv:Body>
    <ec:autorizacionComprobante>
      <claveAccesoComprobante>${accessKey}</claveAccesoComprobante>
    </ec:autorizacionComprobante>
  </soapenv:Body>
</soapenv:Envelope>`;

  const authorizationResponse = await fetch(endpoints.autorizacion, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: '',
    },
    body: autorizacionEnvelope,
  });

  const authorizationXml = await authorizationResponse.text();
  const authorizationState = parseText(authorizationXml, 'estado');
  const authorizationMessages = parseMessages(authorizationXml);
  const authorizationNumber = parseText(authorizationXml, 'numeroAutorizacion');
  const authorizationDate = parseText(authorizationXml, 'fechaAutorizacion');

  return {
    ok: authorizationState === 'AUTORIZADO',
    estado: authorizationState ?? 'PENDIENTE',
    mensajes: authorizationMessages,
    numeroAutorizacion: authorizationNumber,
    fechaAutorizacion: authorizationDate,
    rawRecepcion: recepcionXml,
    rawAutorizacion: authorizationXml,
  };
};
