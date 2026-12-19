/** Archivos en Vercel Blob: tipo real por bytes, rutas por empresa y el .p12 nunca se descarga. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { blobs } from '@vercel/blob';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { makePng } from '../png-helper';

let A: Tenant;
let B: Tenant;
before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

function subir(user: Tenant['owner'], companyId: string, scope: string, bytes: Uint8Array, type: string, name: string) {
  const form = new FormData();
  form.append('companyId', companyId);
  form.append('scope', scope);
  form.append('file', new Blob([Buffer.from(bytes)], { type }), name);
  return call('blob/upload', 'POST', { user, body: form });
}

test('un PDF de factura se guarda bajo la empresa con su tipo real', async () => {
  const r = await subir(A.owner, A.companyId, 'sales-invoice', PDF, 'application/pdf', 'Factura Nº 001.pdf');
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.pathname, new RegExp(`^company-assets/${A.companyId}/facturas-ventas/\\d+-[0-9a-f]{8}-Factura-N-001\\.pdf$`));
  assert.equal(blobs.get(r.json.pathname)?.contentType, 'application/pdf');
});

test('el tipo lo deciden los bytes, no lo que diga el navegador', async () => {
  const html = await subir(A.owner, A.companyId, 'product-image', new TextEncoder().encode('<html><script>alert(1)</script>'), 'image/png', 'x.png');
  assert.equal(html.status, 400, 'HTML disfrazado de PNG');
  const pdfComoImagen = await subir(A.owner, A.companyId, 'product-image', PDF, 'image/png', 'x.png');
  assert.equal(pdfComoImagen.status, 400, 'un PDF no es imagen de producto');
  const png = await subir(A.owner, A.companyId, 'product-image', makePng(20, 20), 'text/html', 'foto.html');
  assert.equal(png.status, 200, png.text);
  assert.ok(png.json.pathname.endsWith('-foto.png'), 'la extensión se corrige a la real');
  assert.equal(blobs.get(png.json.pathname)?.contentType, 'image/png');
});

test('el comprobante de pago también se valida y el certificado ya no se sube por aquí', async () => {
  const comprobante = await subir(A.contador, A.companyId, 'billing-proof', new TextEncoder().encode('MZ ejecutable'), 'application/pdf', 'pago.pdf');
  assert.equal(comprobante.status, 400);
  const p12 = await subir(A.owner, A.companyId, 'fiscal-certificate', new Uint8Array([0x30, 0x82, 1, 2]), 'application/x-pkcs12', 'firma.p12');
  assert.equal(p12.status, 400);
});

test('una empresa no sube archivos a otra', async () => {
  const r = await subir(B.owner, A.companyId, 'sales-invoice', PDF, 'application/pdf', 'f.pdf');
  assert.equal(r.status, 403);
});

test('el .p12 de firma no se descarga ni se borra por la API de archivos, ni siquiera el dueño', async () => {
  const cert = `company-assets/${A.companyId}/certificado/1-firma.p12`;
  blobs.set(cert, { body: 'p12', contentType: 'application/x-pkcs12' });
  const leer = await call('blob/file', 'GET', { user: A.owner, query: { companyId: A.companyId, pathname: cert } });
  assert.equal(leer.status, 403);
  const borrar = await call('blob/delete', 'DELETE', { user: A.owner, body: { companyId: A.companyId, pathname: cert } });
  assert.equal(borrar.status, 403);
  assert.ok(blobs.has(cert));
});

test('una sesión revocada o inventada ya no lee archivos', async () => {
  const r = await subir(A.owner, A.companyId, 'sales-invoice', PDF, 'application/pdf', 'f.pdf');
  const leer = await call('blob/file', 'GET', {
    user: A.owner,
    query: { companyId: A.companyId, pathname: r.json.pathname },
    headers: { 'x-contabflow-session-id': 'sesion-inventada' },
  });
  assert.notEqual(leer.status, 200);
  const bien = await call('blob/file', 'GET', { user: A.owner, query: { companyId: A.companyId, pathname: r.json.pathname } });
  assert.equal(bien.status, 200);
});

test('borrar: solo archivos propios y no se aceptan rutas con ..', async () => {
  const r = await subir(A.owner, A.companyId, 'sales-invoice', PDF, 'application/pdf', 'borrar.pdf');
  const ajeno = await call('blob/delete', 'DELETE', { user: B.owner, body: { companyId: B.companyId, pathname: r.json.pathname } });
  assert.equal(ajeno.status, 403);
  const truco = await call('blob/delete', 'DELETE', {
    user: B.owner,
    body: { companyId: B.companyId, pathname: `company-assets/${B.companyId}/../${A.companyId}/facturas-ventas/x.pdf` },
  });
  assert.equal(truco.status, 403);
  const propio = await call('blob/delete', 'DELETE', { user: A.owner, body: { companyId: A.companyId, pathname: r.json.pathname } });
  assert.equal(propio.status, 200);
  assert.ok(!blobs.has(r.json.pathname));
});
