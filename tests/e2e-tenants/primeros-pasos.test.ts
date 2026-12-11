/** Guía de primeros pasos (ítem 51) por la ruta real: cada paso se marca con datos de la empresa. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { accessKey } from '../received-fixture';

let A: Tenant;
let B: Tenant;
const company = () => adminDb.collection('companies').doc(A.companyId);
const guia = (user = A.owner) => call('onboarding', 'GET', { user, query: { companyId: A.companyId } });
const estado = (r: any, id: string) => r.json.steps.find((s: any) => s.id === id).state;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

test('empresa recién creada: RUC válido pero faltan datos del emisor; el contador activo cuenta', async () => {
  const r = await guia();
  assert.equal(r.status, 200, r.text);
  assert.equal(estado(r, 'empresa'), 'cur');
  assert.equal(estado(r, 'equipo'), 'done');
  assert.equal(r.json.oculta, false);
});

test('cada paso se marca solo con datos reales', async () => {
  await company().collection('config').doc('perfil_firma').set(
    { direccion_matriz: 'Av. Principal 123', codigo_establecimiento: '001', punto_emision: '001', certificado_pathname: 'firestore:firma_certificado', ambiente: 'pruebas' },
    { merge: true }
  );
  let r = await guia();
  assert.equal(estado(r, 'empresa'), 'done');
  assert.equal(estado(r, 'firma'), 'cur'); // cargada pero sin verificar con su clave
  await company().collection('config').doc('perfil_firma').set({ certificado_verificado_at: '2026-12-01T10:00:00Z', fecha_vigencia: '2027-08-14' }, { merge: true });
  await company().collection('facturas').doc('f-pruebas').set({ estadoSRI: 'AUTORIZADO', claveAcceso: accessKey({ fecha: '2026-12-02', ruc: PERFIL_A.ruc, ambiente: '1', secuencial: 1 }) });
  r = await guia();
  assert.equal(estado(r, 'firma'), 'done');
  assert.equal(r.json.firmaVence, '2027-08-14');
  assert.equal(estado(r, 'pruebas'), 'done');
  assert.equal(estado(r, 'produccion'), 'cur');

  await company().collection('config').doc('perfil_firma').set({ ambiente: 'produccion' }, { merge: true });
  assert.equal(estado(await guia(), 'produccion'), 'cur'); // falta una factura real
  await company().collection('facturas').doc('f-real').set({ estadoSRI: 'AUTORIZADO', claveAcceso: accessKey({ fecha: '2026-12-03', ruc: PERFIL_A.ruc, ambiente: '2', secuencial: 1 }) });
  await company().collection('journal_entries').doc('apertura-2026').set({ status: 'POSTED', date: '2026-01-01', reference: { module: 'apertura', operationId: '2026' }, createdAt: Timestamp.now() });
  r = await guia();
  assert.equal(estado(r, 'produccion'), 'done');
  assert.equal(estado(r, 'saldos'), 'done');
  assert.equal(r.json.terminado, true);
  assert.equal(r.json.completados, 6);
});

test('ocultar y volver a mostrar es por usuario', async () => {
  assert.equal((await call('onboarding', 'PUT', { user: A.owner, body: { companyId: A.companyId, oculta: true } })).status, 200);
  assert.equal((await guia()).json.oculta, true);
  assert.equal((await guia(A.contador)).json.oculta, false);
  await call('onboarding', 'PUT', { user: A.owner, body: { companyId: A.companyId, oculta: false } });
  assert.equal((await guia()).json.oculta, false);
});

test('«¿Te sirvió?» guarda solo artículos existentes', async () => {
  assert.equal((await call('ayuda/feedback', 'POST', { user: A.owner, body: { articleId: 'firma', util: true } })).status, 200);
  assert.equal((await call('ayuda/feedback', 'POST', { user: A.owner, body: { articleId: 'no-existe', util: true } })).status, 400);
  assert.equal((await call('ayuda/feedback', 'POST', { user: null, body: { articleId: 'firma', util: true } })).status, 401);
});

test('aislamiento: otra empresa no ve la guía', async () => {
  assert.equal((await guia(B.owner)).status, 403);
});
