/**
 * Clave de cifrado cambiada (FIRMA_ENCRYPTION_KEY): el caso que dejó a un dueño sin poder entrar.
 * - El código de la app de autenticación responde un mensaje claro (503 MFA_SECRET_UNREADABLE), nunca
 *   el texto interno de Node («Unsupported state or unable to authenticate data»).
 * - Los códigos de recuperación siguen funcionando (no dependen de la clave).
 * - /api/health registra el testigo, responde 200 con la clave correcta y 503 con otra.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { clearMfaCache } from '@/lib/mfa-guard';
import { readFileSync } from 'node:fs';
import { CANARY_PATH, CANARY_TEXT, isUnhealthy, resetEncryptionKeyCheckCache } from '@/lib/encryption-key-check';
import { currentStep, totpAt } from '@/lib/totp';
import { call, type TestUser } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

const CLAVE_ORIGINAL = randomBytes(32).toString('base64');
const CLAVE_NUEVA = randomBytes(32).toString('base64');
process.env.FIRMA_ENCRYPTION_KEY = CLAVE_ORIGINAL;

let A: Tenant;
let secreto = '';
let recuperacion: string[] = [];

async function nuevaSesion(user: TestUser, id: string): Promise<TestUser> {
  await adminDb.collection('users').doc(user.uid).collection('sessions').doc(id).set({ status: 'active', lastSeenAt: Timestamp.now() });
  return { ...user, sessionId: id };
}

before(async () => {
  process.env.MFA_ENFORCE = 'false';
  A = await seedTenant(PERFIL_A);
  delete process.env.MFA_ENFORCE;
  clearMfaCache();
  const setup = await call('security/mfa', 'POST', { user: A.owner, body: { action: 'setup' } });
  secreto = setup.json.secret;
  const ok = await call('security/mfa', 'POST', { user: A.owner, body: { action: 'enable', code: totpAt(secreto, currentStep()) } });
  assert.equal(ok.status, 200, ok.text);
  recuperacion = ok.json.recoveryCodes;
});

test('health con la clave correcta: registra el testigo y luego responde ok', async () => {
  resetEncryptionKeyCheckCache();
  const primera = await call('health', 'GET', {});
  assert.equal(primera.status, 200, primera.text);
  assert.equal(primera.json.encryptionKey, 'registrada');
  const testigo = (await adminDb.collection('platform_config').doc('encryption_key_canary').get()).data()!;
  assert.match(String(testigo.value), /^enc:v1:/);
  assert.ok(!JSON.stringify(testigo).includes(CLAVE_ORIGINAL), 'la clave no se guarda');

  resetEncryptionKeyCheckCache();
  const segunda = await call('health', 'GET', {});
  assert.equal(segunda.json.encryptionKey, 'ok');
  assert.equal(segunda.json.ok, true);
});

test('con otra clave: el código de la app da un mensaje claro, sin el texto de Node', async () => {
  process.env.FIRMA_ENCRYPTION_KEY = CLAVE_NUEVA;
  const ses = await nuevaSesion(A.owner, 'ses-clave-cambiada');
  const r = await call('security/mfa', 'POST', { user: ses, body: { action: 'verify', code: totpAt(secreto, currentStep() + 1) } });
  assert.equal(r.status, 503, r.text);
  assert.equal(r.json.code, 'MFA_SECRET_UNREADABLE');
  assert.match(r.json.error, /código de recuperación/);
  assert.doesNotMatch(r.text, /Unsupported state|unable to authenticate/i);
});

test('con otra clave: el código de recuperación sigue funcionando', async () => {
  const ses = await nuevaSesion(A.owner, 'ses-clave-cambiada-rec');
  const r = await call('security/mfa', 'POST', { user: ses, body: { action: 'verify', code: recuperacion[0] } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.method, 'recovery');
});

test('con otra clave: /api/health responde 503 no_coincide (el monitor avisa)', async () => {
  resetEncryptionKeyCheckCache();
  const r = await call('health', 'GET', {});
  assert.equal(r.status, 503, r.text);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.encryptionKey, 'no_coincide');
});

test('al restaurar la clave original, todo vuelve a funcionar', async () => {
  process.env.FIRMA_ENCRYPTION_KEY = CLAVE_ORIGINAL;
  resetEncryptionKeyCheckCache();
  assert.equal((await call('health', 'GET', {})).status, 200);
  const ses = await nuevaSesion(A.owner, 'ses-clave-restaurada');
  const r = await call('security/mfa', 'POST', { user: ses, body: { action: 'verify', code: totpAt(secreto, currentStep() + 1) } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.method, 'totp');
});

test('la app interna lee el mismo testigo (mismo documento y texto)', () => {
  const admin = readFileSync('apps/admin/src/lib/encryption-key-check.ts', 'utf8');
  assert.ok(admin.includes(`'${CANARY_TEXT}'`));
  assert.ok(admin.includes(`collection('${CANARY_PATH.collection}').doc('${CANARY_PATH.doc}')`));
});

test('health en rojo solo si la clave no coincide, o si falta en producción', () => {
  assert.equal(isUnhealthy('no_coincide', 'preview'), true);
  assert.equal(isUnhealthy('sin_clave', 'production'), true);
  assert.equal(isUnhealthy('sin_clave', 'preview'), false);
  assert.equal(isUnhealthy('no_verificado', 'production'), false);
  assert.equal(isUnhealthy('registrada', 'production'), false);
});

test('claves mezcladas: con FIRMA_ENCRYPTION_KEY_ANTERIOR entra y el secreto se migra a la clave actual', async () => {
  // El secreto de A está cifrado con CLAVE_ORIGINAL. Producción pasa a CLAVE_NUEVA y deja la original como anterior.
  process.env.FIRMA_ENCRYPTION_KEY = CLAVE_NUEVA;
  process.env.FIRMA_ENCRYPTION_KEY_ANTERIOR = CLAVE_ORIGINAL;
  const mfa = adminDb.collection('users').doc(A.owner.uid).collection('private').doc('mfa');
  await mfa.set({ lastUsedStep: 0 }, { merge: true }); // las pruebas anteriores ya usaron los pasos vigentes
  const antes = (await mfa.get()).data()!.secret;
  const ses = await nuevaSesion(A.owner, 'ses-clave-anterior');
  const r = await call('security/mfa', 'POST', { user: ses, body: { action: 'verify', code: totpAt(secreto, currentStep()) } });
  assert.equal(r.status, 200, r.text);
  const despues = (await adminDb.collection('users').doc(A.owner.uid).collection('private').doc('mfa').get()).data()!.secret;
  assert.notEqual(despues, antes, 'se volvió a cifrar');

  // Ya migrado: funciona aunque se quite la clave anterior.
  delete process.env.FIRMA_ENCRYPTION_KEY_ANTERIOR;
  await adminDb.collection('users').doc(A.owner.uid).collection('private').doc('mfa').set({ lastUsedStep: 0 }, { merge: true });
  const ses2 = await nuevaSesion(A.owner, 'ses-clave-migrada');
  const r2 = await call('security/mfa', 'POST', { user: ses2, body: { action: 'verify', code: totpAt(secreto, currentStep()) } });
  assert.equal(r2.status, 200, r2.text);
  process.env.FIRMA_ENCRYPTION_KEY = CLAVE_ORIGINAL;
});
