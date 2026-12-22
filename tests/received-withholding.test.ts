import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessKeyCheckDigit } from '@/lib/received-docs';
import { documentNumber, normalizeReceivedLines, parseWithholdingXml, withheldValue } from '@/lib/received-withholding';

const factura = { subtotal: 4540, ivaTotal: 369 };
const renta = { impuesto: '1', codigo: '312', baseImponible: 4540, porcentaje: 2, valorRetenido: 90.8 };
const iva = { impuesto: '2', codigo: '1', baseImponible: 369, porcentaje: 30, valorRetenido: 110.7 };

test('totales de renta e IVA (operación del 05-dic de E1)', () => {
  const r = normalizeReceivedLines([renta, iva], factura);
  assert.deepEqual([r.totalRenta, r.totalIva, r.total], [90.8, 110.7, 201.5]);
  assert.equal(withheldValue(4650, 1.75), 81.38);
});

test('rechaza valores que no cuadran o pasan de la factura', () => {
  assert.throws(() => normalizeReceivedLines([], factura), /al menos una/);
  assert.throws(() => normalizeReceivedLines([{ ...renta, valorRetenido: 95 }], factura), /no coincide/);
  assert.throws(() => normalizeReceivedLines([{ ...renta, baseImponible: 5000, valorRetenido: 100 }], factura), /supera el subtotal/);
  assert.throws(() => normalizeReceivedLines([{ ...iva, baseImponible: 4540, valorRetenido: 1362 }], factura), /supera el IVA/);
  assert.throws(() => normalizeReceivedLines([{ ...renta, impuesto: '6' }], factura), /renta o de IVA/);
  // Un documento de apertura no guarda subtotal: no se limita por base.
  assert.equal(normalizeReceivedLines([renta], { esApertura: true }).total, 90.8);
});

test('número de documento', () => {
  assert.equal(documentNumber('001-001-301'), '001-001-000000301');
  assert.equal(documentNumber('001001000000301'), '001-001-000000301');
  assert.equal(documentNumber('301'), null);
  assert.equal(documentNumber('1-1-301'), null);
});

const EMISOR = '1899911047001';
const EMPRESA = '1899901025001';
const clave = (() => {
  const base = `0512202607${EMISOR}1001001000000045123456781`;
  return base + accessKeyCheckDigit(base);
})();
const xml = (cuerpo: string, sujeto = EMPRESA) => `<autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${clave}</numeroAutorizacion><comprobante><![CDATA[<?xml version="1.0"?>
<comprobanteRetencion id="comprobante" version="2.0.0"><infoTributaria><razonSocial>Supermercado La Floresta S.A.</razonSocial><ruc>${EMISOR}</ruc><claveAcceso>${clave}</claveAcceso><codDoc>07</codDoc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>000000045</secuencial></infoTributaria>
<infoCompRetencion><fechaEmision>05/12/2026</fechaEmision><identificacionSujetoRetenido>${sujeto}</identificacionSujetoRetenido></infoCompRetencion>${cuerpo}</comprobanteRetencion>]]></comprobante></autorizacion>`;
const ret = (c: string, cod: string, base: string, p: string, v: string) =>
  `<codigo>${c}</codigo><codigoRetencion>${cod}</codigoRetencion><baseImponible>${base}</baseImponible><porcentajeRetener>${p}</porcentajeRetener><valorRetenido>${v}</valorRetenido>`;
const v2 = `<docsSustento><docSustento><numDocSustento>001001000000131</numDocSustento><retenciones><retencion>${ret('1', '312', '4540.00', '2.00', '90.80')}</retencion><retencion>${ret('2', '1', '369.00', '30.00', '110.70')}</retencion></retenciones></docSustento>
<docSustento><numDocSustento>001001000000999</numDocSustento><retenciones><retencion>${ret('1', '312', '100.00', '2.00', '2.00')}</retencion></retenciones></docSustento></docsSustento>`;
const esperado = { rucEmpresa: EMPRESA, rucCliente: EMISOR, numeroFactura: '001-001-000000131' };

test('lee el XML 2.0.0 y toma solo lo de esta factura', () => {
  const r = parseWithholdingXml(xml(v2), esperado);
  assert.equal(r.numero, '001-001-000000045');
  assert.equal(r.fecha, '2026-12-05');
  assert.equal(r.autorizacion, clave);
  assert.equal(normalizeReceivedLines(r.lines, factura).total, 201.5);
});

test('lee también el esquema 1.0.0', () => {
  const v1 = `<impuestos><impuesto>${ret('1', '312', '4540.00', '2.00', '90.80')}<codDocSustento>01</codDocSustento><numDocSustento>001001000000131</numDocSustento></impuesto></impuestos>`;
  assert.equal(parseWithholdingXml(xml(v1), esperado).lines.length, 1);
});

test('rechaza un XML de otra empresa, de otro cliente o de otra factura', () => {
  assert.throws(() => parseWithholdingXml(xml(v2, '1799999999001'), esperado), /no es para tu empresa/);
  assert.throws(() => parseWithholdingXml(xml(v2), { ...esperado, rucCliente: '1799999999001' }), /no el cliente/);
  assert.throws(() => parseWithholdingXml(xml(v2), { ...esperado, numeroFactura: '001-001-000000777' }), /no trae valores/);
  assert.throws(() => parseWithholdingXml(xml(v2).replace('<estado>AUTORIZADO', '<estado>RECHAZADO'), esperado), /no está autorizado/);
  assert.throws(() => parseWithholdingXml('<factura/>', esperado), /no es un comprobante de retención/);
});
