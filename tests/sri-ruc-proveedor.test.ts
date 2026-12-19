/**
 * Resolución NAC-DGERCGC26-00000027 · ficha técnica offline v2.34, Anexo 26 (obligatorio desde el
 * 26-sep-2026): todo comprobante emitido con un sistema de terceros lleva
 * <infoAdicional><campoAdicional nombre="RUC Proveedor">RUC</campoAdicional></infoAdicional>.
 * Las pruebas de cada tipo de comprobante (sri-firma, sri-nota-credito, sri-nota-debito, sri-retencion,
 * sri-guia-remision, sri-liquidacion-compra) validan contra el XSD oficial con este campo incluido.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { validateXML } from 'xmllint-wasm';
import { buildInvoiceXml, createAccessKey, RUC_PROVEEDOR_CAMPO, sriProviderRuc } from '../src/lib/sri';
import { parseRide } from '../src/lib/ride';

const XSD_DIR = path.join(__dirname, 'fixtures', 'sri-xsd');
const facturaXsd = fs.readFileSync(path.join(XSD_DIR, 'factura_V1.1.0.xsd'), 'utf8');
const dsigXsd = fs
  .readFileSync(path.join(XSD_DIR, 'xmldsig-core-schema.xsd'), 'utf8')
  .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
  .replace(/<!DOCTYPE[^>]*>/, '');

const previo = process.env.SRI_PROVEEDOR_RUC;
afterEach(() => {
  if (previo === undefined) delete process.env.SRI_PROVEEDOR_RUC;
  else process.env.SRI_PROVEEDOR_RUC = previo;
});

function factura() {
  const accessKey = createAccessKey({ fechaEmision: '2026-12-18', ruc: '1760758613001', ambiente: 'pruebas', establecimiento: '001', puntoEmision: '001', secuencial: '000000009' });
  return buildInvoiceXml({
    company: { name: 'EMPRESA CLIENTE', ruc: '1760758613001' },
    firma: { ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '001', direccion_matriz: 'Ambato', direccion_establecimiento: 'Ambato', nombre_comercial: 'CLIENTE' },
    obligaciones: { obligado_contabilidad: false },
    invoice: {
      numero: '001-001-000000009', fechaEmision: '2026-12-18', clienteNombre: 'Consumidor', clienteIdentificacion: '1712345678',
      subtotal: 10, descuentoTotal: 0, ivaTotal: 1.5, total: 11.5,
      items: [{ codigo: 'A', descripcion: 'Servicio', cantidad: 1, precioUnitario: 10, descuento: 0, tarifaIva: 15, total: 10 }],
    },
    accessKey,
  });
}

describe('RUC del proveedor del sistema (Anexo 26)', () => {
  it('va en infoAdicional como «RUC Proveedor» y la factura sigue siendo válida contra el XSD', async () => {
    process.env.SRI_PROVEEDOR_RUC = '1891234567001';
    const xml = factura();
    assert.match(xml, /<infoAdicional>\s*<campoAdicional nombre="RUC Proveedor">1891234567001<\/campoAdicional>\s*<\/infoAdicional>\s*<\/factura>/);
    const r = await validateXML({
      xml: [{ fileName: 'factura.xml', contents: xml }],
      schema: [{ fileName: 'factura_V1.1.0.xsd', contents: facturaXsd }],
      preload: [{ fileName: 'xmldsig-core-schema.xsd', contents: dsigXsd }],
    });
    assert.equal(r.valid, true, JSON.stringify(r.errors));
    // El RIDE (PDF) lo muestra en «Información adicional».
    const ride = parseRide(xml);
    assert.deepEqual(ride.adicionales, [{ nombre: RUC_PROVEEDOR_CAMPO, valor: '1891234567001' }]);
  });

  it('acepta el RUC con guiones o espacios y rechaza uno que no sea de 13 dígitos terminado en 001', () => {
    process.env.SRI_PROVEEDOR_RUC = ' 1891234567-001 ';
    assert.equal(sriProviderRuc(), '1891234567001');
    process.env.SRI_PROVEEDOR_RUC = '1891234567';
    assert.equal(sriProviderRuc(), null);
    process.env.SRI_PROVEEDOR_RUC = '1891234567002';
    assert.equal(sriProviderRuc(), null);
  });

  it('sin SRI_PROVEEDOR_RUC no se agrega el nodo (y no se inventa un RUC)', () => {
    delete process.env.SRI_PROVEEDOR_RUC;
    assert.doesNotMatch(factura(), /infoAdicional/);
  });
});
