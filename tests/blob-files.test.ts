/** Reglas de archivos en Blob: detección de tipo, nombres seguros, rutas y cabeceras. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPathname,
  detectFileType,
  isCertificatePath,
  pathnameBelongsToCompany,
  safeFileHeaders,
  safeFileName,
  validateUpload,
} from '../src/lib/blob-files';

const bytes = (...values: number[]) => new Uint8Array(values);

test('detecta PNG, JPG, WebP y PDF por sus bytes', () => {
  assert.equal(detectFileType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))?.mime, 'image/png');
  assert.equal(detectFileType(bytes(0xff, 0xd8, 0xff, 0xe0))?.mime, 'image/jpeg');
  assert.equal(detectFileType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))?.mime, 'image/webp');
  assert.equal(detectFileType(new TextEncoder().encode('%PDF-1.7'))?.mime, 'application/pdf');
  assert.equal(detectFileType(new TextEncoder().encode('<svg onload=alert(1)>')), null);
  assert.equal(detectFileType(new TextEncoder().encode('<html>')), null);
});

test('valida tamaño y tipo según el uso', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4');
  assert.ok('type' in validateUpload('purchase-invoice', pdf));
  assert.ok('error' in validateUpload('product-image', pdf));
  assert.ok('error' in validateUpload('purchase-invoice', new Uint8Array()));
  const grande = new Uint8Array(2 * 1024 * 1024 + 1);
  grande.set([0xff, 0xd8, 0xff]);
  assert.match((validateUpload('product-image', grande) as { error: string }).error, /2 MB/);
});

test('nombres seguros con la extensión real', () => {
  assert.equal(safeFileName('Factura Nº 001 (copia).PDF', 'pdf'), 'Factura-N-001-copia.pdf');
  assert.equal(safeFileName('../../etc/passwd', 'png'), 'etc-passwd.png');
  assert.equal(safeFileName('', 'jpg'), 'archivo.jpg');
  assert.equal(safeFileName('a'.repeat(200), 'pdf').length, 64);
  assert.equal(buildPathname('billing-proof', 'emp1', 'pago.png', 'png', '1-abc'), 'billing-proofs/emp1/1-abc-pago.png');
  assert.equal(buildPathname('product-image', 'emp1', 'x', 'webp', '1-abc'), 'company-assets/emp1/productos/1-abc-x.webp');
});

test('rutas por empresa y certificado', () => {
  assert.ok(pathnameBelongsToCompany('company-assets/emp1/productos/a.png', 'emp1'));
  assert.ok(!pathnameBelongsToCompany('company-assets/emp2/productos/a.png', 'emp1'));
  assert.ok(!pathnameBelongsToCompany('company-assets/emp1/../emp2/a.png', 'emp1'));
  assert.ok(!pathnameBelongsToCompany('billing-proofs/emp1/a.png', 'emp1', ['company-assets']));
  assert.ok(isCertificatePath('company-assets/emp1/certificado/1-firma.p12'));
  assert.ok(!isCertificatePath('company-assets/emp1/logo/x.png'));
});

test('solo imágenes y PDF se muestran; lo demás se descarga como binario', () => {
  const pdf = safeFileHeaders('application/pdf', 'company-assets/e/facturas-ventas/1-f.pdf');
  assert.equal(pdf['Content-Type'], 'application/pdf');
  assert.match(pdf['Content-Disposition'], /^inline; filename="1-f.pdf"$/);
  const html = safeFileHeaders('text/html', 'uploads/e/x.html');
  assert.equal(html['Content-Type'], 'application/octet-stream');
  assert.match(html['Content-Disposition'], /^attachment/);
  assert.match(html['Content-Security-Policy'], /sandbox/);
});
