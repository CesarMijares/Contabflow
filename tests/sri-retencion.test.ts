import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, before } from 'node:test';
import { validateXML } from 'xmllint-wasm';
import { makeP12 } from './p12-helper';
import { buildWithholdingXml, createAccessKey, signXml } from '../src/lib/sri';
import {
  normalizeWithholdingLines,
  purchaseBalanceCents,
  purchaseTaxBases,
  supplierDocumentDigits,
  withholdingTotals,
} from '../src/lib/withholding';

const XSD_DIR = path.join(__dirname, 'fixtures', 'sri-xsd');
const retXsd = fs.readFileSync(path.join(XSD_DIR, 'ComprobanteRetencion_V2.0.0.xsd'), 'utf8');
const dsigXsd = fs
  .readFileSync(path.join(XSD_DIR, 'xmldsig-core-schema.xsd'), 'utf8')
  .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
  .replace(/<!DOCTYPE[^>]*>/, '');

const validar = (xml: string) =>
  validateXML({
    xml: [{ fileName: 'ret.xml', contents: xml }],
    schema: [{ fileName: 'ComprobanteRetencion_V2.0.0.xsd', contents: retXsd }],
    preload: [{ fileName: 'xmldsig-core-schema.xsd', contents: dsigXsd }],
  });

// Compra: 100 al 15 % y 20 al 0 %  → subtotal 120, IVA 15, total 135.
const compra = {
  numeroDocumento: '001-001-000000123',
  proveedorRuc: '1790012345001',
  subtotal: 120,
  iva: 15,
  total: 135,
  items: [
    { cantidad: 2, precioCompra: 50, ivaPorcentaje: 15, subtotal: 100 },
    { cantidad: 1, precioCompra: 20, ivaPorcentaje: 0, subtotal: 20 },
  ],
};

function comprobante(obligaciones: Record<string, unknown> = {}, proveedorId = '1790012345001') {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-04', ruc: '1760758613001', ambiente: 'pruebas',
    establecimiento: '001', puntoEmision: '002', secuencial: '000000001', codDoc: '07',
  });
  const lineas = normalizeWithholdingLines(
    [
      { impuesto: '1', codigo: '312', baseImponible: 120 },
      { impuesto: '2', codigo: '1', baseImponible: 15 },
    ],
    compra
  );
  const { bases } = purchaseTaxBases(compra);
  const xml = buildWithholdingXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: { ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '002', direccion_matriz: 'Ambato', direccion_establecimiento: 'Ambato' },
    obligaciones,
    retencion: {
      numero: '001-002-000000001',
      fechaEmision: '2026-12-04',
      proveedorNombre: 'Proveedor <Prueba> & Cía',
      proveedorIdentificacion: proveedorId,
      docSustento: {
        codSustento: '01',
        numero: supplierDocumentDigits(compra.numeroDocumento)!,
        fechaEmision: '2026-12-02',
        numeroAutorizacion: '0212202601179001234500110010010000001231234567811',
        totalSinImpuestos: 120,
        importeTotal: 135,
        bases,
        formaPago: '20',
      },
      retenciones: lineas,
    },
    accessKey,
  });
  return { xml, accessKey, lineas };
}

describe('comprobante de retención electrónico (V2.0.0)', () => {
  let p12: Buffer;
  const password = 'clave-prueba';
  before(() => {
    p12 = makeP12(password);
  });

  it('el porcentaje sale del catálogo vigente y el valor se recalcula', () => {
    const { lineas, accessKey } = comprobante();
    assert.equal(accessKey.slice(8, 10), '07');
    assert.deepEqual(
      lineas.map((l) => [l.codigo, l.porcentaje, l.valorRetenido]),
      [['312', 2, 2.4], ['1', 30, 4.5]]
    );
    assert.deepEqual(withholdingTotals(lineas), { totalRenta: 2.4, totalIva: 4.5, total: 6.9 });
  });

  it('cumple el XSD (RUC, cédula, contribuyente especial, agente y RIMPE)', async () => {
    for (const [obligaciones, id] of [
      [{}, '1790012345001'],
      [{}, '1712345678'],
      [{ contribuyente_especial: true, contribuyente_especial_resolucion: '12345', agente_retencion_resolucion: '1', contribuyente_rimpe: true }, '1790012345001'],
    ] as const) {
      const { xml } = comprobante(obligaciones as any, id);
      const r = await validar(xml);
      assert.equal(r.valid, true, `${JSON.stringify(obligaciones)}: ${JSON.stringify(r.errors)}`);
    }
    const { xml } = comprobante();
    assert.match(xml, /<periodoFiscal>12\/2026<\/periodoFiscal>/);
    assert.match(xml, /<numDocSustento>001001000000123<\/numDocSustento>/);
    assert.match(xml, /<codigoRetencion>312<\/codigoRetencion>\s*<baseImponible>120.00<\/baseImponible>\s*<porcentajeRetener>2.00<\/porcentajeRetener>\s*<valorRetenido>2.40<\/valorRetenido>/);
    assert.match(xml, /<codigoPorcentaje>4<\/codigoPorcentaje>\s*<baseImponible>100.00<\/baseImponible>/);
    assert.ok(!xml.includes('<Prueba>'));
  });

  it('firmado sigue cumpliendo el XSD', async () => {
    const firmado = signXml({ xml: comprobante().xml, p12, password, tipo: 'retencion' });
    assert.match(firmado, /<ds:Signature/);
    const r = await validar(firmado);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
  });

  it('rechaza códigos fuera de la tabla y bases mayores que la compra', () => {
    assert.throws(() => normalizeWithholdingLines([{ impuesto: '1', codigo: '999', baseImponible: 10 }], compra), /tabla vigente/);
    assert.throws(() => normalizeWithholdingLines([{ impuesto: '1', codigo: '312', baseImponible: 121 }], compra), /supera el subtotal/);
    assert.throws(() => normalizeWithholdingLines([{ impuesto: '2', codigo: '1', baseImponible: 16 }], compra), /supera el IVA/);
    assert.throws(() => normalizeWithholdingLines([], compra), /al menos una/);
    // Un porcentaje enviado por el navegador se ignora.
    const [l] = normalizeWithholdingLines([{ impuesto: '1', codigo: '303', baseImponible: 100, porcentaje: 1 }], compra);
    assert.equal(l.porcentaje, 10);
  });

  it('seguros 322: se ingresa la prima y la base es el 10 % de la prima', () => {
    const [l] = normalizeWithholdingLines([{ impuesto: '1', codigo: '322', baseImponible: 120 }], compra);
    assert.equal(l.primaSeguro, 120);
    assert.equal(l.baseImponible, 12);
    assert.equal(l.porcentaje, 2);
    assert.equal(l.valorRetenido, 0.24);
    // La prima no puede superar el subtotal de la compra.
    assert.throws(() => normalizeWithholdingLines([{ impuesto: '1', codigo: '322', baseImponible: 121 }], compra), /supera el subtotal/);
  });

  it('el saldo por pagar descuenta pagos y retención', () => {
    assert.equal(purchaseBalanceCents({ total: 135, pagosTotal: 50, retencionesTotal: 6.9 }), 7810);
    assert.equal(purchaseBalanceCents({ total: 135, pagosTotal: 135, retencionesTotal: 6.9 }), 0);
  });
});

describe('RIDE del comprobante de retención', () => {
  it('lee el XML autorizado y genera el PDF', async () => {
    const { buildRidePdf, parseRide } = await import('../src/lib/ride');
    const { xml, accessKey } = comprobante();
    const autorizado = `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${accessKey}</numeroAutorizacion><fechaAutorizacion>2026-12-04T10:00:00-05:00</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[${xml}]]></comprobante></autorizacion>`;
    const ride = parseRide(autorizado);
    assert.equal(ride.tipo, 'retencion');
    assert.equal(ride.periodoFiscal, '12/2026');
    assert.equal(ride.comprador.identificacion, '1790012345001');
    assert.equal(ride.importeTotal, '6.90');
    assert.deepEqual(
      ride.retenciones!.map((r) => [r.impuesto, r.codigo, r.numero, r.valorRetenido]),
      [['RENTA', '312', '001-001-000000123', '2.40'], ['IVA', '1', '001-001-000000123', '4.50']]
    );
    const pdf = await buildRidePdf(ride);
    assert.ok(pdf.length > 1000);
    if (process.env.RIDE_OUT) fs.writeFileSync(process.env.RIDE_OUT, pdf);
  });
});
