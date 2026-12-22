import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, before } from 'node:test';
import { validateXML } from 'xmllint-wasm';
import { makeP12 } from './p12-helper';
import { buildCreditNoteXml, createAccessKey, creditNoteTotals, signXml } from '../src/lib/sri';
import { PDFDocument } from 'pdf-lib';
import { buildRidePdf, parseRide } from '../src/lib/ride';

const XSD_DIR = path.join(__dirname, 'fixtures', 'sri-xsd');
const ncXsd = fs.readFileSync(path.join(XSD_DIR, 'NotaCredito_V1.1.0.xsd'), 'utf8');
const dsigXsd = fs
  .readFileSync(path.join(XSD_DIR, 'xmldsig-core-schema.xsd'), 'utf8')
  .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
  .replace(/<!DOCTYPE[^>]*>/, '');

async function validarXsd(xml: string) {
  return validateXML({
    xml: [{ fileName: 'nota.xml', contents: xml }],
    schema: [{ fileName: 'NotaCredito_V1.1.0.xsd', contents: ncXsd }],
    preload: [{ fileName: 'xmldsig-core-schema.xsd', contents: dsigXsd }],
  });
}

type Linea = { tarifaIva: number; precioUnitario: number; cantidad?: number; descuento?: number };

function nota(lineas: Linea[], { obligaciones = {} as Record<string, unknown>, motivo = 'Devolución de mercadería' } = {}) {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-04', ruc: '1760758613001', ambiente: 'pruebas',
    establecimiento: '001', puntoEmision: '002', secuencial: '000000003', codDoc: '04',
  });
  const xml = buildCreditNoteXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: {
      ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '002',
      direccion_matriz: 'Huachi Loreto', direccion_establecimiento: 'Ambato', nombre_comercial: 'IATALENTHUB',
    },
    obligaciones,
    nota: {
      numero: '001-002-000000003', fechaEmision: '2026-12-04',
      clienteNombre: 'Cliente <Prueba> & Cía', clienteIdentificacion: '1712345678',
      motivo,
      docModificado: { numero: '001-002-000000007', fechaEmision: '2026-12-02' },
      items: lineas.map((l, i) => ({
        codigo: `COD-${i}`, descripcion: `Servicio ${i}`, cantidad: l.cantidad ?? 1,
        precioUnitario: l.precioUnitario, descuento: l.descuento ?? 0, tarifaIva: l.tarifaIva,
      })),
    },
    accessKey,
  });
  return { xml, accessKey };
}

describe('nota de crédito electrónica (notaCredito V1.1.0)', () => {
  let p12: Buffer;
  const password = 'clave-prueba';
  before(() => {
    p12 = makeP12(password);
  });

  it('la clave de acceso lleva el tipo 04 y el dígito verificador', () => {
    const { accessKey } = nota([{ tarifaIva: 15, precioUnitario: 10 }]);
    assert.equal(accessKey.length, 49);
    assert.equal(accessKey.slice(8, 10), '04');
  });

  it('cumple el XSD con IVA 15%, 0% y descuento', async () => {
    const { xml } = nota([
      { tarifaIva: 15, precioUnitario: 10, cantidad: 2, descuento: 10 },
      { tarifaIva: 0, precioUnitario: 5 },
    ]);
    const r = await validarXsd(xml);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
    assert.match(xml, /<codDocModificado>01<\/codDocModificado>/);
    assert.match(xml, /<numDocModificado>001-002-000000007<\/numDocModificado>/);
    assert.match(xml, /<fechaEmisionDocSustento>02\/12\/2026<\/fechaEmisionDocSustento>/);
    // 2 × 10 − 10 % = 18.00 + IVA 2.70; 5.00 al 0 %.
    assert.match(xml, /<totalSinImpuestos>23.00<\/totalSinImpuestos>/);
    assert.match(xml, /<valorModificacion>25.70<\/valorModificacion>/);
    assert.ok(!xml.includes('<Prueba>'), 'el nombre del comprador va escapado');
  });

  it('cumple el XSD con contribuyente especial y RIMPE', async () => {
    const { xml } = nota([{ tarifaIva: 15, precioUnitario: 1 }], {
      obligaciones: { contribuyente_especial: true, contribuyente_especial_resolucion: '12345', agente_retencion_resolucion: 'NAC-DNCRASC20-00000001', contribuyente_rimpe: true },
    });
    const r = await validarXsd(xml);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
  });

  it('firmada con XAdES-BES sigue cumpliendo el XSD', async () => {
    const { xml } = nota([{ tarifaIva: 15, precioUnitario: 10 }]);
    const firmado = signXml({ xml, p12, password, tipo: 'notaCredito' });
    assert.match(firmado, /<ds:Signature/);
    const r = await validarXsd(firmado);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
  });

  it('los totales coinciden con los del XML', () => {
    const t = creditNoteTotals([
      { codigo: 'A', descripcion: 'A', cantidad: 2, precioUnitario: 10, descuento: 10, tarifaIva: 15 },
      { codigo: 'B', descripcion: 'B', cantidad: 1, precioUnitario: 5, descuento: 0, tarifaIva: 0 },
    ]);
    assert.deepEqual(t, { subtotal: 23, descuentoTotal: 2, ivaTotal: 2.7, total: 25.7 });
  });

  it('exige número del SRI en la factura modificada y un motivo', () => {
    assert.throws(() => nota([{ tarifaIva: 15, precioUnitario: 1 }], { motivo: '  ' }), /razón/);
    assert.throws(
      () =>
        buildCreditNoteXml({
          company: { name: 'X', ruc: '1760758613001' },
          firma: { ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '001', direccion_matriz: 'a', direccion_establecimiento: 'a' },
          obligaciones: {},
          nota: {
            numero: '001-001-000000001', fechaEmision: '2026-12-04', clienteNombre: 'C', clienteIdentificacion: '1712345678',
            motivo: 'x', docModificado: { numero: 'FAC-20261204-0001', fechaEmision: '2026-12-01' },
            items: [{ codigo: 'A', descripcion: 'A', cantidad: 1, precioUnitario: 1, descuento: 0, tarifaIva: 15 }],
          },
          accessKey: '1'.repeat(49),
        }),
      /número del SRI/
    );
  });

  it('el RIDE reconoce la nota de crédito: factura modificada, motivo y totales', async () => {
    const { xml, accessKey } = nota([
      { tarifaIva: 15, precioUnitario: 10, cantidad: 2, descuento: 10 },
      { tarifaIva: 0, precioUnitario: 5 },
    ]);
    const firmado = signXml({ xml, p12, password, tipo: 'notaCredito' });
    const autorizado = `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${accessKey}</numeroAutorizacion><fechaAutorizacion>2026-12-04T10:00:00-05:00</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[${firmado}]]></comprobante></autorizacion>`;
    const r = parseRide(autorizado);
    assert.equal(r.tipo, 'notaCredito');
    assert.deepEqual(r.docModificado, { tipo: 'FACTURA', numero: '001-002-000000007', fechaEmision: '02/12/2026' });
    assert.equal(r.motivo, 'Devolución de mercadería');
    assert.equal(r.importeTotal, '25.70');
    assert.equal(r.totalDescuento, '2.00');
    assert.equal(r.detalles[0].codigo, 'COD-0');
    assert.deepEqual(r.totales.map((t) => t.tarifa).sort(), ['0', '15']);
    assert.equal(r.pagos.length, 0);
    const pdf = await buildRidePdf(r);
    assert.equal((await PDFDocument.load(pdf)).getTitle(), 'RIDE Nota de crédito 001-002-000000003');
    if (process.env.RIDE_NC_OUT) fs.writeFileSync(process.env.RIDE_NC_OUT, pdf);
  });
});
