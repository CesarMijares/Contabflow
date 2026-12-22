import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, before } from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { SignedXml } from 'xml-crypto';
import { validateXML } from 'xmllint-wasm';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { code128Values } from '../src/lib/code128';
import { makePng } from './png-helper';
import { makeP12 } from './p12-helper';
import { buildRidePdf, formatFechaAutorizacion, parseRide } from '../src/lib/ride';

import {
  buildInvoiceXml,
  buildAuthorizedXml,
  codigoFormaPago,
  createAccessKey,
  parseMessages,
  signXml,
  tipoIdentificacionComprador,
} from '../src/lib/sri';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '../src/lib/secret-box';
import {
  FIRESTORE_CERT_MARKER,
  assertP12File,
  assertUsableCertificate,
  decryptCertificate,
  encryptCertificate,
  readCertificatePassword,
  resolveCertificatePathname,
} from '../src/lib/sri-certificate';

function sampleInvoiceXml() {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-02',
    ruc: '1760758613001',
    ambiente: 'pruebas',
    establecimiento: '001',
    puntoEmision: '001',
    secuencial: '000000001',
  });
  const xml = buildInvoiceXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: {
      ambiente: 'pruebas',
      codigo_establecimiento: '001',
      punto_emision: '001',
      direccion_matriz: 'Ambato',
      direccion_establecimiento: 'Ambato',
      nombre_comercial: 'IATALENTHUB',
    },
    obligaciones: { obligado_contabilidad: false },
    invoice: {
      numero: '001-001-000000001',
      fechaEmision: '2026-12-02',
      clienteNombre: 'Cliente & Asociados',
      clienteIdentificacion: '1712345678',
      subtotal: 100,
      descuentoTotal: 0,
      ivaTotal: 15,
      total: 115,
      items: [
        { codigo: 'SRV-1', descripcion: 'Servicio de prueba', cantidad: 1, precioUnitario: 100, descuento: 0, tarifaIva: 15, total: 100 },
      ],
    },
    accessKey,
  });
  return { xml, accessKey };
}

function verify(signedXml: string) {
  const doc = new DOMParser().parseFromString(signedXml, 'text/xml');
  const signature = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0];
  assert.ok(signature, 'el XML firmado debe tener ds:Signature');
  const cert = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'X509Certificate')[0].textContent!.replace(/\s+/g, '');
  const pem = `-----BEGIN CERTIFICATE-----\n${cert.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
  const sig = new SignedXml({ publicCert: pem, getCertFromKeyInfo: () => pem });
  sig.loadSignature(signature as unknown as Node);
  return sig.checkSignature(signedXml);
}

describe('firma electrónica XAdES-BES (SRI)', () => {
  const password = 'Clave-de-prueba-123';
  let p12: Buffer;

  before(() => {
    p12 = makeP12(password);
  });

  it('firma una factura con estructura XAdES-BES y la firma se puede verificar', () => {
    const { xml } = sampleInvoiceXml();
    const signed = signXml({ xml, p12, password });

    assert.match(signed, /<ds:Signature[^>]*Id="Signature/);
    assert.match(signed, /<etsi:SignedProperties|<xades:SignedProperties|SignedProperties/);
    assert.match(signed, /SigningCertificate/);
    assert.match(signed, /<ds:SignatureMethod Algorithm="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#rsa-sha1"/);
    assert.match(signed, /enveloped-signature/);
    assert.ok(signed.trim().endsWith('</factura>'));
    assert.equal(verify(signed), true);
  });

  it('detecta si alguien altera la factura después de firmarla', () => {
    const { xml } = sampleInvoiceXml();
    const signed = signXml({ xml, p12, password });
    const tampered = signed.replace('<importeTotal>115.00</importeTotal>', '<importeTotal>1.00</importeTotal>');
    assert.notEqual(tampered, signed);
    assert.throws(() => {
      if (!verify(tampered)) throw new Error('firma inválida');
    });
  });

  it('rechaza una contraseña incorrecta con un mensaje claro', () => {
    const { xml } = sampleInvoiceXml();
    assert.throws(() => signXml({ xml, p12, password: 'otra' }), /contraseña/i);
  });

  it('valida el certificado antes de emitir: contraseña, vencido y aún no vigente', async () => {
    const info = await assertUsableCertificate(p12, password);
    assert.match(info.owner, /CN=PRUEBA CONTABFLOW/);
    await assert.rejects(assertUsableCertificate(p12, 'mala'), /contraseña/i);
    const vencido = makeP12(password, { daysValid: 10, offsetDays: -20 });
    await assert.rejects(assertUsableCertificate(vencido, password), /venció/);
    const futuro = makeP12(password, { daysValid: 10, offsetDays: 5 });
    await assert.rejects(assertUsableCertificate(futuro, password), /todavía no está vigente/);
  });
});

describe('cifrado de la contraseña del certificado', () => {
  before(() => {
    process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  });

  it('cifra y descifra sin guardar el texto en claro', () => {
    const stored = encryptSecret('Mi$Clave');
    assert.ok(isEncryptedSecret(stored));
    assert.ok(!stored.includes('Mi$Clave'));
    assert.notEqual(encryptSecret('Mi$Clave'), stored, 'cada cifrado usa un IV distinto');
    assert.equal(decryptSecret(stored), 'Mi$Clave');
  });

  it('falla si el valor cifrado fue alterado', () => {
    const stored = encryptSecret('Mi$Clave');
    const parts = stored.split(':');
    const data = Buffer.from(parts[4], 'base64url');
    data[0] ^= 1;
    parts[4] = data.toString('base64url');
    assert.throws(() => decryptSecret(parts.join(':')));
  });

  it('falla con otra clave de cifrado', () => {
    const stored = encryptSecret('Mi$Clave');
    process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    assert.throws(() => decryptSecret(stored));
  });

  it('exige la variable de entorno con 32 bytes', () => {
    const previous = process.env.FIRMA_ENCRYPTION_KEY;
    delete process.env.FIRMA_ENCRYPTION_KEY;
    assert.throws(() => encryptSecret('x'), /FIRMA_ENCRYPTION_KEY/);
    process.env.FIRMA_ENCRYPTION_KEY = Buffer.from('corta').toString('base64');
    assert.throws(() => encryptSecret('x'), /32 bytes/);
    process.env.FIRMA_ENCRYPTION_KEY = previous;
  });

  it('marca para migrar las contraseñas antiguas en texto plano', () => {
    assert.deepEqual(readCertificatePassword('antigua'), { password: 'antigua', needsMigration: true });
    const stored = encryptSecret('nueva');
    assert.deepEqual(readCertificatePassword(stored), { password: 'nueva', needsMigration: false });
    assert.deepEqual(readCertificatePassword(undefined), { password: '', needsMigration: false });
  });
});

describe('ubicación del certificado', () => {
  it('solo acepta certificados de la carpeta de la propia empresa', () => {
    assert.equal(
      resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp1/certificado/1-firma.p12' }),
      'company-assets/emp1/certificado/1-firma.p12'
    );
    assert.equal(resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp2/certificado/1-firma.p12' }), null);
    assert.equal(resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp1/certificado/../../emp2/x.p12' }), null);
    assert.equal(resolveCertificatePathname('emp1', { certificado_pathname: 'company-assets/emp1/logo/x.png' }), null);
  });

  it('recupera el pathname de configuraciones antiguas que solo guardaban la URL interna', () => {
    const url = `/api/blob/file?companyId=emp1&pathname=${encodeURIComponent('company-assets/emp1/certificado/9-f.p12')}`;
    assert.equal(resolveCertificatePathname('emp1', { certificado_url: url }), 'company-assets/emp1/certificado/9-f.p12');
    assert.equal(resolveCertificatePathname('emp1', { certificado_url: 'https://evil.example/x.p12' }), null);
  });
});

const XSD_DIR = path.join(__dirname, 'fixtures', 'sri-xsd');
const facturaXsd = fs.readFileSync(path.join(XSD_DIR, 'factura_V1.1.0.xsd'), 'utf8');
const dsigXsd = fs.readFileSync(path.join(XSD_DIR, 'xmldsig-core-schema.xsd'), 'utf8')
  // La copia del W3C declara un DTD remoto: se quita para validar sin red.
  .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
  .replace(/<!DOCTYPE[^>]*>/, '');

async function validarXsd(xml: string) {
  const result = await validateXML({
    xml: [{ fileName: 'factura.xml', contents: xml }],
    schema: [{ fileName: 'factura_V1.1.0.xsd', contents: facturaXsd }],
    preload: [{ fileName: 'xmldsig-core-schema.xsd', contents: dsigXsd }],
  });
  return result;
}

type Linea = { tarifaIva: number; precioUnitario: number; cantidad?: number; descuento?: number };

function factura(
  lineas: Linea[],
  {
    obligaciones = {},
    identificacion = '1712345678',
    formaPago = 'CON UTILIZACION DEL SISTEMA FINANCIERO',
  }: { obligaciones?: Record<string, unknown>; identificacion?: string; formaPago?: string } = {}
) {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-02', ruc: '1760758613001', ambiente: 'pruebas',
    establecimiento: '001', puntoEmision: '002', secuencial: '000000007',
  });
  return buildInvoiceXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: {
      ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '002',
      direccion_matriz: 'Huachi Loreto\nAmbato', direccion_establecimiento: 'Ambato',
      nombre_comercial: 'IATALENTHUB',
    },
    obligaciones,
    invoice: {
      numero: '001-002-000000007', fechaEmision: '2026-12-02',
      clienteNombre: 'Cliente <Prueba> & Cía', clienteIdentificacion: identificacion,
      subtotal: 0, descuentoTotal: 0, ivaTotal: 0, total: 0, formaPago,
      items: lineas.map((l, i) => ({
        codigo: `COD-${i}`, descripcion: `Servicio ${i}`, cantidad: l.cantidad ?? 1,
        precioUnitario: l.precioUnitario, descuento: l.descuento ?? 0, tarifaIva: l.tarifaIva, total: 0,
      })),
    },
    accessKey,
  });
}

const tag = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((m) => m[1]);

describe('XML de la factura contra el esquema del SRI (factura V1.1.0)', () => {
  it('venta a crédito: el pago lleva plazo y unidad de tiempo y cumple el XSD', async () => {
    const accessKey = createAccessKey({
      fechaEmision: '2026-12-02', ruc: '1760758613001', ambiente: 'pruebas',
      establecimiento: '001', puntoEmision: '002', secuencial: '000000008',
    });
    const xml = buildInvoiceXml({
      company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
      firma: { ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '002', direccion_matriz: 'Ambato', direccion_establecimiento: 'Ambato' },
      obligaciones: {},
      invoice: {
        numero: '001-002-000000008', fechaEmision: '2026-12-02', clienteNombre: 'Cliente', clienteIdentificacion: '1712345678',
        subtotal: 0, descuentoTotal: 0, ivaTotal: 0, total: 0,
        pago: { formaPago: '20', plazo: 30, unidadTiempo: 'dias' },
        items: [{ codigo: 'A', descripcion: 'A', cantidad: 1, precioUnitario: 10, descuento: 0, tarifaIva: 15, total: 0 }],
      },
      accessKey,
    });
    assert.match(xml, /<formaPago>20<\/formaPago>\s*<total>11.50<\/total>\s*<plazo>30<\/plazo>\s*<unidadTiempo>dias<\/unidadTiempo>/);
    const r = await validarXsd(xml);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
  });

  it('factura con IVA 15 % cumple el XSD y cuadra totales y pagos', async () => {
    const xml = factura([{ tarifaIva: 15, precioUnitario: 33.33, cantidad: 3, descuento: 10 }]);
    const result = await validarXsd(xml);
    assert.equal(result.valid, true, result.errors.map((e) => e.message).join('\n'));
    assert.deepEqual(tag(xml, 'totalSinImpuestos'), ['89.99']);
    assert.deepEqual(tag(xml, 'totalDescuento'), ['10.00']);
    assert.deepEqual(tag(xml, 'importeTotal'), ['103.49']);
    assert.deepEqual(tag(xml, 'formaPago'), ['20']);
    assert.deepEqual(tag(xml, 'total'), ['103.49']);
    assert.ok(!xml.includes('contribuyenteRimpe'));
  });

  it('agrupa tarifas distintas en un totalImpuesto por cada tarifa', async () => {
    const xml = factura([
      { tarifaIva: 15, precioUnitario: 10 },
      { tarifaIva: 0, precioUnitario: 5 },
      { tarifaIva: 15, precioUnitario: 20 },
    ]);
    assert.equal((await validarXsd(xml)).valid, true);
    const totales = xml.split('<totalConImpuestos>')[1].split('</totalConImpuestos>')[0];
    assert.equal((totales.match(/<totalImpuesto>/g) || []).length, 2);
    assert.match(totales, /<codigoPorcentaje>4<\/codigoPorcentaje>\s*<baseImponible>30\.00<\/baseImponible>[\s\S]*?<valor>4\.50<\/valor>/);
    assert.match(totales, /<codigoPorcentaje>0<\/codigoPorcentaje>\s*<baseImponible>5\.00<\/baseImponible>/);
    assert.deepEqual(tag(xml, 'importeTotal'), ['39.50']);
  });

  it('negocio popular RIMPE: leyenda, IVA 0 % y XSD válido, también firmado', async () => {
    const xml = factura([{ tarifaIva: 0, precioUnitario: 508.41 }], {
      obligaciones: { contribuyente_rimpe: true, negocio_popular: true },
      formaPago: 'SIN UTILIZACION DEL SISTEMA FINANCIERO',
    });
    assert.match(xml, /<dirMatriz>[^<]*<\/dirMatriz>\s*<contribuyenteRimpe>CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE<\/contribuyenteRimpe>/);
    assert.deepEqual(tag(xml, 'formaPago'), ['01']);
    assert.equal((await validarXsd(xml)).valid, true);

    const password = 'x';
    const signed = signXml({ xml, p12: makeP12(password), password });
    const result = await validarXsd(signed);
    assert.equal(result.valid, true, result.errors.map((e) => e.message).join('\n'));
  });

  it('negocio popular no puede facturar con IVA', () => {
    assert.throws(
      () => factura([{ tarifaIva: 15, precioUnitario: 10 }], { obligaciones: { contribuyente_rimpe: true, negocio_popular: true } }),
      /Negocio Popular/
    );
  });

  it('emprendedor RIMPE usa su propia leyenda', () => {
    const xml = factura([{ tarifaIva: 15, precioUnitario: 10 }], { obligaciones: { contribuyente_rimpe: true } });
    assert.match(xml, /<contribuyenteRimpe>CONTRIBUYENTE RÉGIMEN RIMPE<\/contribuyenteRimpe>/);
  });

  it('contribuyente especial solo se incluye con número de resolución válido', async () => {
    const sin = factura([{ tarifaIva: 15, precioUnitario: 10 }], { obligaciones: { contribuyente_especial: true } });
    assert.ok(!sin.includes('contribuyenteEspecial'));
    const con = factura([{ tarifaIva: 15, precioUnitario: 10 }], {
      obligaciones: { contribuyente_especial: true, contribuyente_especial_resolucion: '12345' },
    });
    assert.match(con, /<contribuyenteEspecial>12345<\/contribuyenteEspecial>/);
    assert.equal((await validarXsd(con)).valid, true);
  });

  it('H-21: la factura del agente de retención lleva su resolución, en el XML y en el RIDE', async () => {
    const xml = factura([{ tarifaIva: 15, precioUnitario: 10 }], {
      obligaciones: { agente_retencion: true, agente_retencion_resolucion: 'NAC-DNCRASC20-00000001', contribuyente_especial: true, contribuyente_especial_resolucion: '12345', contribuyente_rimpe: true },
    });
    assert.match(xml, /<\/dirMatriz>\s*<agenteRetencion>1<\/agenteRetencion>/);
    assert.equal((await validarXsd(xml)).valid, true);
    const { parseRide, buildRidePdf } = await import('../src/lib/ride');
    const ride = parseRide(xml);
    assert.equal(ride.agenteRetencion, '1');
    assert.ok((await buildRidePdf(ride)).length > 1000);
  });

  it('rechaza tarifas de IVA que el SRI no tiene', () => {
    assert.throws(() => factura([{ tarifaIva: 10, precioUnitario: 10 }]), /tarifa de IVA 10%/);
  });

  it('escapa caracteres especiales y quita saltos de línea', () => {
    const xml = factura([{ tarifaIva: 0, precioUnitario: 1 }]);
    assert.match(xml, /<razonSocialComprador>Cliente &lt;Prueba&gt; &amp; Cía<\/razonSocialComprador>/);
    assert.match(xml, /<dirMatriz>Huachi Loreto Ambato<\/dirMatriz>/);
  });

  it('tipo de identificación y forma de pago según las tablas del SRI', () => {
    assert.equal(tipoIdentificacionComprador('9999999999999'), '07');
    assert.equal(tipoIdentificacionComprador('1760758613001'), '04');
    assert.equal(tipoIdentificacionComprador('1712345678'), '05');
    assert.equal(tipoIdentificacionComprador('AB123456'), '06');
    assert.equal(codigoFormaPago('SIN UTILIZACION DEL SISTEMA FINANCIERO'), '01');
    assert.equal(codigoFormaPago('CON UTILIZACION DEL SISTEMA FINANCIERO'), '20');
    assert.equal(codigoFormaPago('OTROS CON UTILIZACION DE TERCEROS'), '20');
    assert.equal(codigoFormaPago('19'), '19');
    assert.equal(codigoFormaPago(undefined), '20');
  });
});

describe('respuestas del SRI', () => {
  it('lee los mensajes anidados de una recepción DEVUELTA', () => {
    const xml = `<soap:Envelope><soap:Body><ns2:validarComprobanteResponse><RespuestaRecepcionComprobante>
      <estado>DEVUELTA</estado><comprobantes><comprobante><claveAcceso>123</claveAcceso><mensajes>
      <mensaje><identificador>35</identificador><mensaje>ARCHIVO NO CUMPLE ESTRUCTURA XML</mensaje>
      <informacionAdicional>cvc-complex-type.2.4.a: Invalid content &lt;pagos&gt;</informacionAdicional><tipo>ERROR</tipo></mensaje>
      <mensaje><identificador>60</identificador><mensaje>ESTE PROCESO FUE REALIZADO EN EL AMBIENTE DE PRUEBAS</mensaje><tipo>INFORMATIVO</tipo></mensaje>
      </mensajes></comprobante></comprobantes></RespuestaRecepcionComprobante></ns2:validarComprobanteResponse></soap:Body></soap:Envelope>`;
    assert.deepEqual(parseMessages(xml), [
      '35 · ARCHIVO NO CUMPLE ESTRUCTURA XML · cvc-complex-type.2.4.a: Invalid content <pagos>',
      '60 · ESTE PROCESO FUE REALIZADO EN EL AMBIENTE DE PRUEBAS · (INFORMATIVO)',
    ]);
  });

  it('sin mensajes devuelve lista vacía', () => {
    assert.deepEqual(parseMessages('<estado>RECIBIDA</estado>'), []);
  });
});

describe('certificado guardado en Firestore', () => {
  before(() => {
    process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  });

  it('cifra el .p12 y lo recupera idéntico, y sigue abriendo con su contraseña', async () => {
    const p12 = makeP12('clave');
    const stored = encryptCertificate(p12);
    assert.ok(stored.startsWith('enc:v1:'));
    assert.ok(!stored.includes(p12.toString('base64').slice(0, 40)));
    const back = decryptCertificate(stored);
    assert.ok(back.equals(p12));
    await assertUsableCertificate(back, 'clave');
  });

  it('acepta el marcador de Firestore como ubicación del certificado', () => {
    assert.equal(resolveCertificatePathname('emp1', { certificado_pathname: FIRESTORE_CERT_MARKER }), FIRESTORE_CERT_MARKER);
  });

  it('valida extensión, tamaño y estructura del archivo', async () => {
    await assertP12File('firma.p12', makeP12('x'));
    await assertP12File('firma.PFX', makeP12('x'));
    await assert.rejects(assertP12File('firma.pdf', makeP12('x')), /\.p12 o \.pfx/);
    await assert.rejects(assertP12File('firma.p12', Buffer.alloc(70 * 1024, 1)), /tamaño/);
    await assert.rejects(assertP12File('firma.p12', Buffer.from('no es un certificado')), /no es un certificado|tamaño/);
  });
});

/** Respuesta de autorización del SRI tal como llega (comprobante escapado dentro del SOAP). */
function respuestaAutorizacion(signed: string, escapado = true) {
  const comprobante = escapado
    ? signed.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    : `<![CDATA[${signed}]]>`;
  return `<soap:Envelope><soap:Body><ns2:autorizacionComprobanteResponse><RespuestaAutorizacionComprobante>
    <claveAccesoConsultada>123</claveAccesoConsultada><numeroComprobantes>1</numeroComprobantes><autorizaciones>
    <autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>0312202601176075861300110010020000000021234567814</numeroAutorizacion>
    <fechaAutorizacion>2026-12-03T08:40:12-05:00</fechaAutorizacion><ambiente>PRUEBAS</ambiente>
    <comprobante>${comprobante}</comprobante><mensajes/></autorizacion></autorizaciones>
    </RespuestaAutorizacionComprobante></ns2:autorizacionComprobanteResponse></soap:Body></soap:Envelope>`;
}

describe('XML autorizado y RIDE', () => {
  const password = 'x';
  let signed: string;
  before(() => {
    const xml = factura(
      [
        { tarifaIva: 15, precioUnitario: 33.33, cantidad: 3, descuento: 10 },
        { tarifaIva: 0, precioUnitario: 5 },
      ],
      { formaPago: 'CON UTILIZACION DEL SISTEMA FINANCIERO' }
    );
    signed = signXml({ xml, p12: makeP12(password), password });
  });

  it('arma el XML autorizado con el comprobante firmado intacto (escapado o CDATA)', () => {
    for (const escapado of [true, false]) {
      const autorizado = buildAuthorizedXml(respuestaAutorizacion(signed, escapado))!;
      assert.match(autorizado, /<estado>AUTORIZADO<\/estado>/);
      assert.match(autorizado, /<numeroAutorizacion>0312202601176075861300110010020000000021234567814<\/numeroAutorizacion>/);
      const dentro = autorizado.split('<![CDATA[')[1].split(']]></comprobante>')[0];
      assert.equal(dentro, signed, 'el comprobante firmado no debe cambiar ni un byte');
      assert.equal(verify(dentro), true, 'la firma sigue siendo verificable');
    }
  });

  it('sin <autorizacion> devuelve null', () => {
    assert.equal(buildAuthorizedXml('<estado>NO AUTORIZADO</estado>'), null);
  });

  it('el RIDE lee los datos del XML autorizado', () => {
    const r = parseRide(buildAuthorizedXml(respuestaAutorizacion(signed))!);
    assert.equal(r.numero, '001-002-000000007');
    assert.equal(r.ruc, '1760758613001');
    assert.equal(r.ambiente, 'PRUEBAS');
    assert.equal(r.detalles.length, 2);
    assert.equal(r.importeTotal, '108.49');
    assert.equal(r.totales.length, 2);
    assert.deepEqual(r.pagos, [{ formaPago: '20', total: '108.49' }]);
    assert.equal(r.comprador.razonSocial, 'Cliente <Prueba> & Cía');
    assert.equal(formatFechaAutorizacion(r.autorizacion.fecha), '03/12/2026 08:40:12');
  });

  it('genera un PDF válido de una página, y pagina cuando hay muchas líneas', async () => {
    const r = parseRide(buildAuthorizedXml(respuestaAutorizacion(signed))!);
    const pdf = await PDFDocument.load(await buildRidePdf(r));
    assert.equal(pdf.getPageCount(), 1);
    assert.equal(pdf.getTitle(), 'RIDE Factura 001-002-000000007');

    const largo = { ...r, detalles: Array.from({ length: 60 }, (_, i) => ({ ...r.detalles[0], codigo: `L${i}`, descripcion: 'Servicio con descripción larga '.repeat(3) })) };
    const pdfLargo = await PDFDocument.load(await buildRidePdf(largo));
    assert.ok(pdfLargo.getPageCount() >= 2);
  });

  it('el RIDE incluye el logo del emisor y sigue saliendo si el logo está dañado', async () => {
    const r = parseRide(buildAuthorizedXml(respuestaAutorizacion(signed))!);
    const imagenes = async (bytes: Uint8Array) => {
      const doc = await PDFDocument.load(bytes);
      const xobjects = doc.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'));
      return xobjects instanceof PDFDict ? xobjects.keys().length : 0;
    };
    assert.equal(await imagenes(await buildRidePdf(r)), 0);
    const conLogo = await buildRidePdf(r, { logo: { bytes: makePng(400, 100), type: 'png' } });
    assert.equal(await imagenes(conLogo), 1);
    const danado = await buildRidePdf(r, { logo: { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), type: 'png' } });
    assert.equal((await PDFDocument.load(danado)).getPageCount(), 1);
    assert.equal(await imagenes(danado), 0);
  });

  it('código de barras Code 128 de la clave de acceso (49 dígitos)', () => {
    const v = code128Values('0312202601176075861300110010020000000021234567814');
    assert.equal(v[0], 105); // inicio C
    assert.equal(v[v.length - 1], 106); // fin
    assert.equal(v[25], 100); // cambio a B para el dígito impar final
  });
});

it('clave de cifrado distinta: error tipado y mensaje sin detalles de Node', async () => {
  const { encryptSecret, decryptSecret, EncryptionKeyMismatchError } = await import('../src/lib/secret-box');
  const { safeErrorMessage } = await import('../src/lib/http-error');
  const previa = process.env.FIRMA_ENCRYPTION_KEY;
  const { randomBytes } = await import('node:crypto');
  process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  const cifrado = encryptSecret('secreto');
  process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  const err = (() => {
    try {
      decryptSecret(cifrado);
    } catch (e) {
      return e;
    }
  })();
  assert.ok(err instanceof EncryptionKeyMismatchError);
  assert.doesNotMatch(String((err as Error).message), /Unsupported state|unable to authenticate/i);
  assert.match(safeErrorMessage(new Error('Unsupported state or unable to authenticate data'), 'Falló.'), /^Falló\. \(ref\. /);
  process.env.FIRMA_ENCRYPTION_KEY = previa;
});
