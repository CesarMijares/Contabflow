/** Comprobantes recibidos (ítem 45): claves de acceso y lectura del XML de facturas. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeAccessKey, extractAccessKeys, isForCompany, parseInvoiceXml, purchaseLines, suggestProduct, validAccessKey } from '../src/lib/received-docs';
import { accessKey, invoiceXml } from './received-fixture';

const RUC_PROV = '1790234567001';
const RUC_EMPRESA = '1790012345001';

test('claves de acceso: dígito verificador, extracción desde un reporte y decodificación', () => {
  const k = accessKey({ fecha: '2026-11-05', ruc: RUC_PROV, secuencial: 45871 });
  assert.equal(validAccessKey(k), true);
  const mala = k.slice(0, 48) + String((Number(k[48]) + 1) % 10);
  assert.equal(validAccessKey(mala), false);
  const reporte = `COMPROBANTE\tSERIE\tCLAVE\nFactura\t001-001-000045871\t${k}\nFactura\t001-001-000000002\t${mala}\nNota\t${k}\n123${'4'.repeat(49)}`;
  assert.deepEqual(extractAccessKeys(reporte), [k]);
  const d = decodeAccessKey(k);
  assert.deepEqual([d.fechaEmision, d.tipo, d.rucEmisor, d.ambiente, d.numero], ['2026-11-05', '01', RUC_PROV, 'produccion', '001-001-000045871']);
});

test('factura autorizada: datos, líneas e IVA que cuadran', () => {
  const f = invoiceXml({
    ruc: RUC_PROV,
    razonSocial: 'DISTRIBUIDORA EL ANCLA S.A.',
    comprador: RUC_EMPRESA,
    fecha: '2026-11-05',
    secuencial: 45871,
    lines: [
      { codigo: 'ANC-001', descripcion: 'Cuaderno universitario 100 h', cantidad: 200, precio: 1.9, tarifa: 15 },
      { codigo: 'ANC-014', descripcion: 'Esfero azul caja x12', cantidad: 20, precio: 12, tarifa: 15 },
      { codigo: 'ANC-220', descripcion: 'Resma papel bond A4', cantidad: 10, precio: 20, tarifa: 15 },
    ],
  });
  const inv = parseInvoiceXml(f.xml);
  assert.ok(!('error' in inv));
  if ('error' in inv) return;
  assert.equal(inv.claveAcceso, f.clave);
  assert.equal(inv.numero, '001-001-000045871');
  assert.equal(inv.fechaEmision, '2026-11-05');
  assert.deepEqual([inv.subtotal, inv.iva, inv.total], [820, 123, 943]);
  assert.equal(inv.lines.length, 3);
  assert.equal(inv.email, 'facturacion@proveedor.test');
  assert.equal(inv.cuadra, true);
  assert.equal(isForCompany(inv.identificacionComprador, RUC_EMPRESA), true);
  const lines = purchaseLines(inv);
  assert.equal(Math.round(lines.reduce((s, l) => s + l.cantidad * l.precioCompra, 0) * 100) / 100, 820);
  // También sin el envoltorio de autorización.
  const sin = parseInvoiceXml(invoiceXml({ ruc: RUC_PROV, razonSocial: 'X', comprador: RUC_EMPRESA, fecha: '2026-11-05', secuencial: 2, lines: [{ codigo: 'A', descripcion: 'A', cantidad: 1, precio: 10, tarifa: 0 }], authorized: false }).xml);
  assert.ok(!('error' in sin) && sin.total === 10);
});

test('propina u otros cargos: queda para revisar', () => {
  const f = invoiceXml({ ruc: RUC_PROV, razonSocial: 'GASOLINERA', comprador: RUC_EMPRESA, fecha: '2026-11-18', secuencial: 3, propina: 2, lines: [{ codigo: 'G', descripcion: 'Diésel', cantidad: 10, precio: 3.85, tarifa: 15 }] });
  const inv = parseInvoiceXml(f.xml);
  assert.ok(!('error' in inv));
  if ('error' in inv) return;
  assert.equal(inv.cuadra, false);
  assert.match(String(inv.motivoRevision), /propina/);
});

test('rechazos: no autorizado, no es factura; comprador por cédula del RUC natural', () => {
  assert.ok('error' in parseInvoiceXml('<autorizacion><estado>NO AUTORIZADO</estado><comprobante><![CDATA[<factura/>]]></comprobante></autorizacion>'));
  assert.ok('error' in parseInvoiceXml('<notaCredito><infoTributaria/></notaCredito>'));
  assert.equal(isForCompany('1712345678', '1712345678001'), true);
  assert.equal(isForCompany('1790099999001', RUC_EMPRESA), false);
});

test('producto sugerido: por código, luego por nombre', () => {
  const productos = [
    { id: 'p1', codigo: 'ANC-001', nombre: 'Cuaderno 100 hojas' },
    { id: 'p2', codigo: 'X', nombre: 'Resma papel bond A4' },
  ];
  assert.deepEqual(suggestProduct({ codigo: 'anc-001', descripcion: 'otro' }, productos), { productId: 'p1', por: 'codigo' });
  assert.deepEqual(suggestProduct({ codigo: 'Z', descripcion: 'Resma  papel bond a4' }, productos), { productId: 'p2', por: 'nombre' });
  assert.deepEqual(suggestProduct({ codigo: 'Z', descripcion: 'Nada' }, productos), { productId: null, por: null });
});
