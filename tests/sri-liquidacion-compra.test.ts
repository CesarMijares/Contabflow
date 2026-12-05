import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, before } from 'node:test';
import { validateXML } from 'xmllint-wasm';
import { makeP12 } from './p12-helper';
import { buildPurchaseSettlementXml, createAccessKey, purchaseSettlementTotals, signXml } from '../src/lib/sri';

const XSD_DIR = path.join(__dirname, 'fixtures', 'sri-xsd');
const lcXsd = fs.readFileSync(path.join(XSD_DIR, 'LiquidacionCompra_V1.1.0.xsd'), 'utf8');
const dsigXsd = fs
  .readFileSync(path.join(XSD_DIR, 'xmldsig-core-schema.xsd'), 'utf8')
  .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
  .replace(/<!DOCTYPE[^>]*>/, '');

const validar = (xml: string) =>
  validateXML({
    xml: [{ fileName: 'lc.xml', contents: xml }],
    schema: [{ fileName: 'LiquidacionCompra_V1.1.0.xsd', contents: lcXsd }],
    preload: [{ fileName: 'xmldsig-core-schema.xsd', contents: dsigXsd }],
  });

const items = [
  { codigo: 'PAP-1', descripcion: 'Papa chola (quintal)', cantidad: 10, precioUnitario: 18, descuento: 0, tarifaIva: 0 },
  { codigo: 'FLE', descripcion: 'Flete', cantidad: 1, precioUnitario: 20, descuento: 0, tarifaIva: 15 },
];

function liquidacion({ obligaciones = {} as Record<string, unknown>, identificacion = '1712345678', direccion = 'Píllaro' } = {}) {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-05', ruc: '1760758613001', ambiente: 'pruebas',
    establecimiento: '001', puntoEmision: '002', secuencial: '000000001', codDoc: '03',
  });
  const xml = buildPurchaseSettlementXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: { ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '002', direccion_matriz: 'Ambato', direccion_establecimiento: 'Ambato' },
    obligaciones,
    liquidacion: {
      numero: '001-002-000000001',
      fechaEmision: '2026-12-05',
      proveedorNombre: 'José <Agricultor> & Hijos',
      proveedorIdentificacion: identificacion,
      proveedorDireccion: direccion,
      items,
      formaPago: '01',
    },
    accessKey,
  });
  return { xml, accessKey };
}

describe('liquidación de compra electrónica (liquidacionCompra V1.1.0)', () => {
  let p12: Buffer;
  const password = 'clave-prueba';
  before(() => {
    p12 = makeP12(password);
  });

  it('totales y clave tipo 03', () => {
    assert.equal(liquidacion().accessKey.slice(8, 10), '03');
    assert.deepEqual(purchaseSettlementTotals(items), { subtotal: 200, descuentoTotal: 0, ivaTotal: 3, total: 203 });
  });

  it('cumple el XSD (cédula, RUC, pasaporte, sin dirección, especial, agente y RIMPE)', async () => {
    for (const opciones of [
      {},
      { identificacion: '1790012345001' },
      { identificacion: 'AB123456' },
      { direccion: '' },
      { obligaciones: { contribuyente_especial: true, contribuyente_especial_resolucion: '12345', agente_retencion_resolucion: '1', contribuyente_rimpe: true } },
    ]) {
      const r = await validar(liquidacion(opciones as any).xml);
      assert.equal(r.valid, true, `${JSON.stringify(opciones)}: ${JSON.stringify(r.errors)}`);
    }
    const { xml } = liquidacion();
    assert.match(xml, /<tipoIdentificacionProveedor>05<\/tipoIdentificacionProveedor>/);
    assert.match(xml, /<importeTotal>203.00<\/importeTotal>/);
    assert.match(liquidacion({ identificacion: 'AB123456' }).xml, /<tipoIdentificacionProveedor>06</);
    assert.ok(!xml.includes('<Agricultor>'));
  });

  it('firmada sigue cumpliendo el XSD', async () => {
    const firmado = signXml({ xml: liquidacion().xml, p12, password, tipo: 'liquidacionCompra' });
    assert.match(firmado, /<ds:Signature/);
    const r = await validar(firmado);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
  });
});

describe('RIDE de la liquidación de compra', () => {
  it('lee el XML autorizado y genera el PDF', async () => {
    const { buildRidePdf, parseRide } = await import('../src/lib/ride');
    const { xml, accessKey } = liquidacion();
    const autorizado = `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${accessKey}</numeroAutorizacion><fechaAutorizacion>2026-12-05T10:00:00-05:00</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[${xml}]]></comprobante></autorizacion>`;
    const ride = parseRide(autorizado);
    assert.equal(ride.tipo, 'liquidacionCompra');
    assert.equal(ride.comprador.identificacion, '1712345678');
    assert.equal(ride.comprador.razonSocial, 'José <Agricultor> & Hijos');
    assert.equal(ride.importeTotal, '203.00');
    assert.equal(ride.detalles.length, 2);
    assert.equal(ride.docModificado, undefined);
    const pdf = await buildRidePdf(ride);
    assert.ok(pdf.length > 1000);
    if (process.env.RIDE_OUT) fs.writeFileSync(process.env.RIDE_OUT, pdf);
  });
});
