/** Sesión activa obligatoria en todas las rutas de datos (no solo en las 34 que la pedían antes). */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { clearSessionCache } from '@/lib/session-guard';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

let A: Tenant;
before(async () => {
  A = await seedTenant(PERFIL_A);
});

const sesiones = () => adminDb.collection('users').doc(A.contador.uid).collection('sessions');

test('con sesión activa funciona; sin encabezado de sesión, 401', async () => {
  const ok = await call('clientes/list', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(ok.status, 200, ok.text);
  const sin = await call('clientes/list', 'GET', { user: { ...A.contador, sessionId: '' }, query: { companyId: A.companyId } });
  assert.equal(sin.status, 401);
  assert.equal(sin.json.code, 'SESSION_REQUIRED');
});

test('una sesión revocada deja de servir aunque el token de Firebase siga vigente', async () => {
  await sesiones().doc('ses-robada').set({ status: 'active', lastSeenAt: Timestamp.now() });
  const robada = { ...A.contador, sessionId: 'ses-robada' };
  assert.equal((await call('facturacion/list', 'GET', { user: robada, query: { companyId: A.companyId } })).status, 200);
  await sesiones().doc('ses-robada').set({ status: 'revoked' }, { merge: true });
  clearSessionCache(A.contador.uid);
  const r = await call('facturacion/list', 'GET', { user: robada, query: { companyId: A.companyId } });
  assert.equal(r.status, 401);
  assert.match(r.json.error, /revocada/);
});

test('una sesión inventada o vencida por inactividad no sirve', async () => {
  const inventada = await call('clientes/list', 'GET', { user: { ...A.contador, sessionId: 'no-existe' }, query: { companyId: A.companyId } });
  assert.equal(inventada.status, 401);
  assert.match(inventada.json.error, /no registrada/);
  await sesiones().doc('ses-vieja').set({ status: 'active', lastSeenAt: Timestamp.fromMillis(Date.now() - 8 * 86400_000) });
  const vieja = await call('clientes/list', 'GET', { user: { ...A.contador, sessionId: 'ses-vieja' }, query: { companyId: A.companyId } });
  assert.equal(vieja.status, 401);
});

test('la API de ruta también exige sesión activa: Bearer válido sin sesión, 401', async () => {
  // Caso del probador del admin (2026-12-25): ID token por custom token sin
  // cabecera x-contabflow-session-id → 401 «Sesion activa obligatoria.».
  const sin = await call('ruta/bootstrap', 'GET', {
    user: { ...A.contador, sessionId: '' }, query: { companyId: A.companyId },
  });
  assert.equal(sin.status, 401);
  assert.equal(sin.json.code, 'SESSION_REQUIRED');
});

test('las rutas de perfil y sesiones siguen sin exigirla (para poder registrar la sesión)', async () => {
  const r = await call('auth/profile', 'GET', { user: { ...A.contador, sessionId: '' } });
  assert.equal(r.status, 200, r.text);
});
