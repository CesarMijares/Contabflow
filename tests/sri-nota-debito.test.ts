import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, before } from 'node:test';
import { validateXML } from 'xmllint-wasm';
import { makeP12 } from './p12-helper';
import { buildDebitNoteXml, createAccessKey, debitNoteTotals, signXml } from '../src/lib/sri';
import { PDFDocument } from 'pdf-lib';
import { buildRidePdf, parseRide } from '../src/lib/ride';

const XSD_DIR = path.join(__dirname, 'fixtures', 'sri-xsd');
const ndXsd = fs.readFileSync(path.join(XSD_DIR, 'NotaDebito_V1.0.0.xsd'), 'utf8');
const dsigXsd = fs
  .readFileSync(path.join(XSD_DIR, 'xmldsig-core-schema.xsd'), 'utf8')
  .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
  .replace(/<!DOCTYPE[^>]*>/, '');

const validar = (xml: string) =>
  validateXML({
    xml: [{ fileName: 'nd.xml', contents: xml }],
    schema: [{ fileName: 'NotaDebito_V1.0.0.xsd', contents: ndXsd }],
    preload: [{ fileName: 'xmldsig-core-schema.xsd', contents: dsigXsd }],
  });

function nota({ tarifaIva = 15, obligaciones = {} as Record<string, unknown>, plazo = null as number | null } = {}) {
  const accessKey = createAccessKey({
    fechaEmision: '2026-12-04', ruc: '1760758613001', ambiente: 'pruebas',
    establecimiento: '001', puntoEmision: '002', secuencial: '000000002', codDoc: '05',
  });
  const xml = buildDebitNoteXml({
    company: { name: 'MIJARES GUEVARA CESAR ENRIQUE', ruc: '1760758613001' },
    firma: { ambiente: 'pruebas', codigo_establecimiento: '001', punto_emision: '002', direccion_matriz: 'Ambato', direccion_establecimiento: 'Ambato' },
    obligaciones,
    nota: {
      numero: '001-002-000000002', fechaEmision: '2026-12-04',
      clienteNombre: 'Cliente <Prueba> & Cía', clienteIdentificacion: '1712345678',
      docModificado: { numero: '001-002-000000007', fechaEmision: '2026-12-02' },
      motivos: [{ razon: 'Intereses por mora', valor: 10 }, { razon: 'Gastos de envío', valor: 5.5 }],
      tarifaIva,
      pago: { formaPago: '20', plazo, unidadTiempo: plazo ? 'dias' : null },
    },
    accessKey,
  });
  return { xml, accessKey };
}

describe('nota de débito electrónica (notaDebito V1.0.0)', () => {
  let p12: Buffer;
  const password = 'clave-prueba';
  before(() => {
    p12 = makeP12(password);
  });

  it('clave de acceso con tipo 05', () => {
    assert.equal(nota().accessKey.slice(8, 10), '05');
  });

  it('cumple el XSD (IVA 15 %, 0 %, con plazo y con contribuyente especial y RIMPE)', async () => {
    for (const opciones of [
      {},
      { tarifaIva: 0 },
      { plazo: 30 },
      { obligaciones: { contribuyente_especial: true, contribuyente_especial_resolucion: '12345', agente_retencion_resolucion: 'NAC-DNCRASC20-00000001', contribuyente_rimpe: true } },
    ]) {
      const { xml } = nota(opciones as any);
      const r = await validar(xml);
      assert.equal(r.valid, true, `${JSON.stringify(opciones)}: ${JSON.stringify(r.errors)}`);
    }
    const { xml } = nota();
    assert.match(xml, /<totalSinImpuestos>15.50<\/totalSinImpuestos>/);
    assert.match(xml, /<valorTotal>17.83<\/valorTotal>/);
    assert.match(xml, /<razon>Intereses por mora<\/razon>\s*<valor>10.00<\/valor>/);
    assert.ok(!xml.includes('<Prueba>'));
  });

  it('firmada sigue cumpliendo el XSD', async () => {
    const firmado = signXml({ xml: nota().xml, p12, password, tipo: 'notaDebito' });
    assert.match(firmado, /<ds:Signature/);
    const r = await validar(firmado);
    assert.equal(r.valid, true, JSON.stringify(r.errors));
  });

  it('totales iguales a los del XML', () => {
    assert.deepEqual(debitNoteTotals([{ valor: 10 }, { valor: 5.5 }], 15), { subtotal: 15.5, ivaTotal: 2.33, total: 17.83 });
  });

  it('el RIDE muestra la nota de débito con sus motivos, factura modificada y forma de pago', async () => {
    const { xml, accessKey } = nota({ plazo: 30 });
    const firmado = signXml({ xml, p12, password, tipo: 'notaDebito' });
    const autorizado = `<autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${accessKey}</numeroAutorizacion><fechaAutorizacion>2026-12-04T10:00:00-05:00</fechaAutorizacion><comprobante><![CDATA[${firmado}]]></comprobante></autorizacion>`;
    const r = parseRide(autorizado);
    assert.equal(r.tipo, 'notaDebito');
    assert.deepEqual(r.docModificado, { tipo: 'FACTURA', numero: '001-002-000000007', fechaEmision: '02/12/2026' });
    assert.deepEqual(r.detalles.map((d) => [d.descripcion, d.total]), [['Intereses por mora', '10.00'], ['Gastos de envío', '5.50']]);
    assert.equal(r.importeTotal, '17.83');
    assert.equal(r.totales[0].tarifa, '15.00');
    assert.equal(r.pagos[0].plazo, '30');
    const pdf = await buildRidePdf(r);
    assert.equal((await PDFDocument.load(pdf)).getTitle(), 'RIDE Nota de débito 001-002-000000002');
    if (process.env.RIDE_ND_OUT) fs.writeFileSync(process.env.RIDE_ND_OUT, pdf);
  });
});
