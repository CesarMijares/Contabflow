import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, before } from 'node:test';
import { validateXML } from 'xmllint-wasm';
import { makeP12 } from './p12-helper';
import { buildDeliveryGuideXml, createAccessKey, signXml, sriProviderRuc } from '../src/lib/sri';
import { buildRidePdf, parseRide } from '../src/lib/ride';
import { assertWithinInvoiceQuantities, normalizeAcompanante, normalizeGuideItems, normalizeTransportDates, normalizeTransportista } from '../src/lib/delivery-guide';

const XSD_DIR = path.join(__dirname, 'fixtures', 'sri-xsd');
const grXsd = fs.readFileSync(path.join(XSD_DIR, 'GuiaRemision_V1.1.0.xsd'), 'utf8');
const dsigXsd = fs
  .readFileSync(path.join(XSD_DIR, 'xmldsig-core-schema.xsd'), 'utf8')
  .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
  .replace(/<!DOCTYPE[^>]*>/, '');

const validar = (xml: string) =>
  validateXML({
    xml: [{ fileName: 'gr.xml', contents: xml }],
    schema: [{ fileName: 'GuiaRemision_V1.1.0.xsd', contents: grXsd }],
    preload: [{ fileName: 'xmldsig-core-schema.xsd', contents: dsigXsd }],
  });

function guia({ conFactura = true, obligaciones = {} as Record<string, unknown>, transportista = '1712345678', acompanante = undefined as { nombre: string; identificacion: string } | undefined } = {}) {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-04', ruc: '1760758613001', ambiente: 'pruebas',
    establecimiento: '001', puntoEmision: '002', secuencial: '000000001', codDoc: '06',
  });
  const t = normalizeTransportista({ razonSocial: 'Transportes <Andes> & Cía', identificacion: transportista, placa: 'pbc-1234' });
  const xml = buildDeliveryGuideXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: { ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '002', direccion_matriz: 'Ambato', direccion_establecimiento: 'Ambato' },
    obligaciones,
    guia: {
      numero: '001-002-000000001',
      dirPartida: 'Av. Cevallos y Montalvo, Ambato',
      transportista: t,
      acompanante,
      fechaIniTransporte: '2026-12-04',
      fechaFinTransporte: '2026-12-05',
      destinatario: {
        identificacion: '1790012345001',
        razonSocial: 'Ferretería Quito',
        direccion: 'Av. Amazonas N24, Quito',
        motivoTraslado: 'Venta',
        ruta: 'Ambato - Latacunga - Quito',
        docSustento: conFactura
          ? { numero: '001-002-000000007', numeroAutorizacion: '0412202601176075861300110010020000000071234567811', fechaEmision: '2026-12-04' }
          : null,
        detalles: [
          { codigo: 'VAR-1', descripcion: 'Varilla 12 mm', cantidad: 10 },
          { descripcion: 'Cemento 50 kg', cantidad: 2.5 },
        ],
      },
    },
    accessKey,
  });
  return { xml, accessKey, t };
}

describe('guía de remisión electrónica (guiaRemision V1.1.0)', () => {
  let p12: Buffer;
  const password = 'clave-prueba';
  before(() => {
    p12 = makeP12(password);
  });

  it('O-21: el acompañante va en la información adicional, pasa el XSD oficial y sale en el RIDE', async () => {
    const { xml } = guia({ acompanante: { nombre: 'Luis <Pérez> & Co', identificacion: '1809924036' } });
    assert.match(xml, /<campoAdicional nombre="Acompañante">Luis &lt;Pérez&gt; &amp; Co - 1809924036<\/campoAdicional>/);
    const firmado = signXml({ xml, p12, password, tipo: 'guiaRemision' });
    const v = await validar(firmado);
    assert.equal(v.valid, true, JSON.stringify(v.errors));
    const ride = parseRide(firmado);
    assert.equal(ride.guia?.acompanante, 'Luis <Pérez> & Co - 1809924036');
    // No se repite abajo; el «RUC Proveedor» (Anexo 26) sigue saliendo cuando está configurado.
    assert.deepEqual(ride.adicionales, sriProviderRuc() ? [{ nombre: 'RUC Proveedor', valor: sriProviderRuc() }] : []);
    const pdf = await buildRidePdf(ride);
    assert.ok(pdf.length > 1000);
    assert.doesNotMatch(guia().xml, /Acompañante/);
  });

  it('O-21: el acompañante es opcional, pero si se escribe se piden nombre e identificación', () => {
    assert.equal(normalizeAcompanante(undefined), null);
    assert.equal(normalizeAcompanante({ nombre: ' ', identificacion: '' }), null);
    assert.deepEqual(normalizeAcompanante({ nombre: ' Luis  Pérez ', identificacion: 'ab 12345' }), { nombre: 'Luis Pérez', identificacion: 'AB12345' });
    assert.throws(() => normalizeAcompanante({ nombre: 'Luis' }), /cédula/);
    assert.throws(() => normalizeAcompanante({ nombre: 'Luis', identificacion: '123' }), /cédula/);
    assert.throws(() => normalizeAcompanante({ identificacion: '1809924036' }), /nombre del acompañante/);
  });

  it('clave con tipo 06 y transportista normalizado', () => {
    const { accessKey, t } = guia();
    assert.equal(accessKey.slice(8, 10), '06');
    assert.equal(t.placa, 'PBC-1234');
    assert.equal(t.tipoIdentificacion, '05');
    assert.equal(normalizeTransportista({ razonSocial: 'X', identificacion: '1790012345001', placa: 'A' }).tipoIdentificacion, '04');
  });

  it('cumple el XSD (con y sin factura, especial, agente, RIMPE, RUC de transportista)', async () => {
    for (const opciones of [
      {},
      { conFactura: false },
      { transportista: '1790012345001' },
      { obligaciones: { contribuyente_especial: true, contribuyente_especial_resolucion: '12345', agente_retencion_resolucion: '1', contribuyente_rimpe: true } },
    ]) {
      const r = await validar(guia(opciones as any).xml);
      assert.equal(r.valid, true, `${JSON.stringify(opciones)}: ${JSON.stringify(r.errors)}`);
    }
    const { xml } = guia();
    assert.match(xml, /<fechaIniTransporte>04\/12\/2026<\/fechaIniTransporte>/);
    assert.match(xml, /<numDocSustento>001-002-000000007<\/numDocSustento>/);
    assert.match(xml, /<cantidad>2.50<\/cantidad>/);
    assert.ok(!xml.includes('<Andes>'));
    assert.ok(!guia({ conFactura: false }).xml.includes('codDocSustento'));
  });

  it('firmada sigue cumpliendo el XSD', async () => {
    const firmado = signXml({ xml: guia().xml, p12, password, tipo: 'guiaRemision' });
    assert.match(firmado, /<ds:Signature/);
    const r = await validar(firmado);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
  });

  it('valida productos, fechas, transportista y cantidades contra la factura', () => {
    assert.throws(() => normalizeGuideItems([]), /al menos un producto/);
    assert.throws(() => normalizeGuideItems([{ descripcion: 'X', cantidad: 0 }]), /mayor que 0/);
    assert.throws(() => normalizeTransportDates('2026-12-05', '2026-12-04'), /anterior/);
    assert.deepEqual(normalizeTransportDates('2026-12-04', ''), { fechaIni: '2026-12-04', fechaFin: '2026-12-04' });
    assert.throws(() => normalizeTransportista({ razonSocial: 'X', identificacion: '123', placa: 'A' }), /cédula/);
    assert.throws(() => normalizeTransportista({ razonSocial: 'X', identificacion: '1712345678', placa: '' }), /placa/);

    const factura = { numero: '001-001-000000001', items: [{ productoId: 'p1', codigo: 'VAR-1', descripcion: 'Varilla', cantidad: 10 }] };
    const item = (cantidad: number) => normalizeGuideItems([{ productoId: 'p1', descripcion: 'Varilla', cantidad }]);
    assert.doesNotThrow(() => assertWithinInvoiceQuantities(factura, item(10), new Map()));
    assert.throws(() => assertWithinInvoiceQuantities(factura, item(4), new Map([['p1', 7]])), /quedan 3/);
    assert.throws(() => assertWithinInvoiceQuantities(factura, normalizeGuideItems([{ descripcion: 'Otra cosa', cantidad: 1 }]), new Map()), /no está en la factura/);
  });
});

describe('RIDE de la guía de remisión', () => {
  it('lee el XML autorizado y genera el PDF', async () => {
    const { buildRidePdf, parseRide } = await import('../src/lib/ride');
    const { xml, accessKey } = guia();
    const autorizado = `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${accessKey}</numeroAutorizacion><fechaAutorizacion>2026-12-04T10:00:00-05:00</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[${xml}]]></comprobante></autorizacion>`;
    const ride = parseRide(autorizado);
    assert.equal(ride.tipo, 'guiaRemision');
    assert.equal(ride.guia!.transportista.placa, 'PBC-1234');
    assert.equal(ride.guia!.destinatarios[0].sustento?.numero, '001-002-000000007');
    assert.deepEqual(ride.guia!.destinatarios[0].detalles.map((d) => [d.codigo, d.cantidad]), [['VAR-1', '10.00'], ['', '2.50']]);
    const pdf = await buildRidePdf(ride);
    assert.ok(pdf.length > 1000);
    if (process.env.RIDE_OUT) fs.writeFileSync(process.env.RIDE_OUT, pdf);
  });
});
