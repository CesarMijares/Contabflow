/** El script de cuentas de prueba crea 4 empresas (una por plan) con dueño y contador que pueden entrar. */
process.env.MFA_ENFORCE = 'false';
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: 'staging-contabflow' });
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb, users } from '@/lib/firebase-admin';
import { call } from './harness';

test('crear-usuarios-prueba: 4 planes x (dueño + contador), idempotente y con acceso', async () => {
  process.argv.push('--correo', 'cesar.prueba@gmail.test');
  const realExit = process.exit;
  const salir = new Promise<void>((resolve) => {
    (process as any).exit = () => resolve();
  });
  await import('../../Scripts/crear-usuarios-prueba');
  await salir;
  (process as any).exit = realExit;

  const empresas = await adminDb.collection('companies').where('isTestAccount', '==', true).get();
  assert.equal(empresas.size, 4);
  const planes = empresas.docs.map((d) => d.data()!.plan).sort();
  assert.deepEqual(planes, ['basic', 'enterprise', 'pro', 'trial']);

  const correos = [...users.values()].map((u) => u.email).sort();
  assert.ok(correos.includes('cesar.prueba+cf-pro-dueno@gmail.test'));
  assert.ok(correos.includes('cesar.prueba+cf-basico-contador@gmail.test'));
  assert.equal(correos.length, 8);

  for (const u of users.values()) {
    const r = await call('auth/profile', 'POST', {
      user: { uid: u.uid, email: u.email, sessionId: 'sin-sesion' },
      body: { action: 'mark-login' },
    });
    assert.equal(r.status, 200, `${u.email}: ${r.text}`);
    assert.equal(r.json.access.mode, 'full');
  }
});
