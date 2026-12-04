/** Logo del emisor: se guarda en Firestore (no en Blob), se valida y no se cruza entre empresas. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { FIRESTORE_LOGO_MARKER, readCompanyLogo } from '@/lib/company-logo';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { makePng } from '../png-helper';

let A: Tenant;
let B: Tenant;
before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

function subir(t: Tenant, user: Tenant['owner'], bytes: Uint8Array, companyId = t.companyId) {
  const form = new FormData();
  form.append('companyId', companyId);
  form.append('file', new Blob([Buffer.from(bytes)], { type: 'image/png' }), 'logo.png');
  return call('configuracion-fiscal/logo', 'POST', { user, body: form });
}

test('sube un PNG, queda en Firestore y la vista previa lo devuelve', async () => {
  const png = makePng(200, 80);
  const r = await subir(A, A.owner, png);
  assert.equal(r.status, 200, r.text);
  const firma = (await adminDb.collection('companies').doc(A.companyId).collection('config').doc('perfil_firma').get()).data()!;
  assert.equal(firma.logo_pathname, FIRESTORE_LOGO_MARKER);
  const logo = await readCompanyLogo(A.companyId, firma.logo_pathname);
  assert.equal(logo?.type, 'png');
  assert.equal(logo?.bytes.length, png.length);

  const vista = await call('configuracion-fiscal/logo', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(vista.status, 200);
});

test('rechaza archivos que no son imagen, imágenes dañadas y de más de 100 KB', async () => {
  const texto = await subir(A, A.owner, new TextEncoder().encode('<svg onload=alert(1)>'));
  assert.equal(texto.status, 400);
  assert.match(texto.json.error, /PNG o JPG/);
  const danada = await subir(A, A.owner, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0]));
  assert.equal(danada.status, 400);
  const grande = await subir(A, A.owner, new Uint8Array(101 * 1024).fill(0xff));
  assert.equal(grande.status, 400);
  assert.match(grande.json.error, /100 KB/);
});

test('una empresa no puede leer ni cambiar el logo de otra', async () => {
  const ver = await call('configuracion-fiscal/logo', 'GET', { user: B.owner, query: { companyId: A.companyId } });
  assert.equal(ver.status, 403);
  const cambiar = await subir(A, B.owner, makePng(10, 10));
  assert.equal(cambiar.status, 403);
  const quitar = await call('configuracion-fiscal/logo', 'DELETE', { user: B.owner, query: { companyId: A.companyId } });
  assert.equal(quitar.status, 403);
});

test('una ruta de Blob de otra empresa nunca se usa como logo', async () => {
  assert.equal(await readCompanyLogo(A.companyId, `company-assets/${B.companyId}/logo/x.png`), null);
});

test('quitar el logo lo borra', async () => {
  const r = await call('configuracion-fiscal/logo', 'DELETE', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  const vista = await call('configuracion-fiscal/logo', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(vista.status, 404);
});
