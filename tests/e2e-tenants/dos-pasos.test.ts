/**
 * Verificación en dos pasos (TOTP) y acceso al panel de administración.
 * Ejecutar: npm run test:tenants
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';
import { clearMfaCache } from '@/lib/mfa-guard';
import { currentStep, totpAt } from '@/lib/totp';
import { call, type TestUser } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

process.env.FIRMA_ENCRYPTION_KEY = randomBytes(32).toString('base64');

let A: Tenant;
let secreto = '';

async function nuevaSesion(user: TestUser, id: string): Promise<TestUser> {
  await adminDb.collection('users').doc(user.uid).collection('sessions').doc(id).set({ status: 'active', lastSeenAt: Timestamp.now() });
  return { ...user, sessionId: id };
}

before(async () => {
  process.env.MFA_ENFORCE = 'false';
  A = await seedTenant(PERFIL_A);
  delete process.env.MFA_ENFORCE;
  clearMfaCache();
});

test('un dueño sin 2FA no puede usar la app hasta activarla (403 MFA_ENROLL_REQUIRED)', async () => {
  const r = await call('clientes/list', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 403, r.text);
  assert.equal(r.json.code, 'MFA_ENROLL_REQUIRED');
});

test('las rutas de perfil, sesiones y 2FA siguen disponibles para poder activarla', async () => {
  const perfil = await call('auth/profile', 'GET', { user: A.owner });
  assert.equal(perfil.status, 200, perfil.text);
  const estado = await call('security/mfa', 'GET', { user: A.owner });
  assert.equal(estado.status, 200, estado.text);
  assert.equal(estado.json.required, true);
  assert.equal(estado.json.enabled, false);
});

test('un contador (no dueño) sin 2FA trabaja normalmente', async () => {
  const r = await call('clientes/list', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
});

test('activación: QR, código correcto y 10 códigos de recuperación', async () => {
  const setup = await call('security/mfa', 'POST', { user: A.owner, body: { action: 'setup' } });
  assert.equal(setup.status, 200, setup.text);
  assert.match(setup.json.qrDataUrl, /^data:image\/png;base64,/);
  assert.match(setup.json.otpauthUri, /^otpauth:\/\/totp\/ContabFlow/);
  secreto = setup.json.secret;

  const malo = await call('security/mfa', 'POST', { user: A.owner, body: { action: 'enable', code: '000000' } });
  assert.equal(malo.status, 400);

  const ok = await call('security/mfa', 'POST', { user: A.owner, body: { action: 'enable', code: totpAt(secreto, currentStep()) } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.recoveryCodes.length, 10);
  (A as any).recovery = ok.json.recoveryCodes;

  const doc = (await adminDb.collection('users').doc(A.owner.uid).collection('private').doc('mfa').get()).data()!;
  assert.ok(String(doc.secret).startsWith('enc:') || !String(doc.secret).includes(secreto), 'el secreto se guarda cifrado');
  assert.ok(!JSON.stringify(doc).includes((A as any).recovery[0]), 'los códigos de recuperación se guardan como hash');

  const r = await call('clientes/list', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, 'la sesión donde se activó queda verificada');
});

test('otra sesión del dueño exige el código (401 MFA_REQUIRED) y no acepta reutilizarlo', async () => {
  const otra = await nuevaSesion(A.owner, 'ses-otro-dispositivo');
  const r = await call('clientes/list', 'GET', { user: otra, query: { companyId: A.companyId } });
  assert.equal(r.status, 401, r.text);
  assert.equal(r.json.code, 'MFA_REQUIRED');

  const reuso = await call('security/mfa', 'POST', { user: otra, body: { action: 'verify', code: totpAt(secreto, currentStep()) } });
  assert.equal(reuso.status, 400, 'el código ya usado al activar no se acepta otra vez');

  const ok = await call('security/mfa', 'POST', { user: otra, body: { action: 'verify', code: totpAt(secreto, currentStep() + 1) } });
  assert.equal(ok.status, 200, ok.text);
  const despues = await call('clientes/list', 'GET', { user: otra, query: { companyId: A.companyId } });
  assert.equal(despues.status, 200);
});

test('un código de recuperación sirve una sola vez', async () => {
  const s1 = await nuevaSesion(A.owner, 'ses-recuperacion-1');
  const codigo = (A as any).recovery[0];
  const ok = await call('security/mfa', 'POST', { user: s1, body: { action: 'verify', code: codigo } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.method, 'recovery');
  assert.equal(ok.json.recoveryLeft, 9);
  const s2 = await nuevaSesion(A.owner, 'ses-recuperacion-2');
  const otra = await call('security/mfa', 'POST', { user: s2, body: { action: 'verify', code: codigo } });
  assert.equal(otra.status, 400);
});

test('la verificación de una sesión vence a las 12 horas', async () => {
  const s = await nuevaSesion(A.owner, 'ses-vieja');
  await adminDb.collection('users').doc(A.owner.uid).collection('sessions').doc('ses-vieja').set(
    { mfaVerifiedAt: Timestamp.fromMillis(Date.now() - 13 * 3600_000) },
    { merge: true }
  );
  clearMfaCache(A.owner.uid);
  const r = await call('clientes/list', 'GET', { user: s, query: { companyId: A.companyId } });
  assert.equal(r.status, 401);
});

test('fuerza bruta del código: el 7.º intento en 10 min responde 429', async () => {
  const s = await nuevaSesion(A.contador, 'ses-bruta');
  // el contador activa 2FA para tener un factor que atacar
  const setup = await call('security/mfa', 'POST', { user: s, body: { action: 'setup' } });
  const ok = await call('security/mfa', 'POST', { user: s, body: { action: 'enable', code: totpAt(setup.json.secret, currentStep()) } });
  assert.equal(ok.status, 200, ok.text);
  const estados: number[] = [];
  for (let i = 0; i < 7; i++) {
    const r = await call('security/mfa', 'POST', { user: s, body: { action: 'verify', code: String(100000 + i) } });
    estados.push(r.status);
  }
  assert.equal(estados[6], 429, `estados: ${estados}`);
});

test('un dueño no puede desactivar la 2FA', async () => {
  for (const d of (await adminDb.collection('rate_limits').get()).docs) await d.ref.delete();
  const r = await call('security/mfa', 'POST', { user: A.owner, body: { action: 'disable', code: totpAt(secreto, currentStep() + 1) } });
  assert.ok([400, 403].includes(r.status), r.text);
  const doc = await adminDb.collection('users').doc(A.owner.uid).collection('private').doc('mfa').get();
  assert.equal(doc.data()?.enabled, true);
});

test('panel admin: solo correos de ADMIN_PANEL_EMAILS y verificados; sin la variable no hay administradores', () => {
  delete process.env.ADMIN_PANEL_EMAILS;
  assert.equal(isAdminPanelUser({ email: 'alguien@contabflow.app', emailVerified: true }), false, 'se quitó el comodín @contabflow.app');
  process.env.ADMIN_PANEL_EMAILS = 'Jefe@Ejemplo.test, otro@ejemplo.test';
  assert.equal(isAdminPanelUser({ email: 'jefe@ejemplo.test', emailVerified: true }), true);
  assert.equal(isAdminPanelUser({ email: 'jefe@ejemplo.test', emailVerified: false }), false, 'correo sin verificar');
  assert.equal(isAdminPanelUser({ email: 'intruso@ejemplo.test', emailVerified: true }), false);
  delete process.env.ADMIN_PANEL_EMAILS;
});

test('límite de peticiones: la limpieza borra solo registros vencidos', async () => {
  const { cleanupExpiredRateLimits } = await import('@/lib/rate-limit');
  await adminDb.collection('rate_limits').doc('vencido').set({ count: 1, expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  await adminDb.collection('rate_limits').doc('vigente').set({ count: 1, expiresAt: Timestamp.fromMillis(Date.now() + 600_000) });
  await cleanupExpiredRateLimits();
  assert.equal((await adminDb.collection('rate_limits').doc('vencido').get()).exists, false);
  assert.equal((await adminDb.collection('rate_limits').doc('vigente').get()).exists, true);
});
