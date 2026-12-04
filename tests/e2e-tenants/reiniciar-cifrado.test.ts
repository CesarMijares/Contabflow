/** El script de reinicio borra solo lo cifrado (2FA y firma), nada contable. */
process.env.MFA_ENFORCE = 'false';
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: 'staging-contabflow' });
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { seedTenant, PERFIL_A } from './seed';

test('reiniciar-datos-cifrados --confirmar', async () => {
  const A = await seedTenant(PERFIL_A);
  const company = adminDb.collection('companies').doc(A.companyId);
  await adminDb.collection('users').doc(A.owner.uid).collection('private').doc('mfa').set({ enabled: true, secret: 'enc:x' });
  await company.collection('config').doc('firma_certificado').set({ p12_cifrado: 'enc:y' });
  await company.collection('config').doc('perfil_firma').set({ certificado_password: 'enc:z', certificado_pathname: 'firestore', razon: 'X' });
  const asientosAntes = (await company.collection('journal_entries').get()).size;

  process.argv.push('--confirmar');
  const realExit = process.exit;
  const fin = new Promise<void>((resolve) => {
    (process as any).exit = () => resolve();
  });
  const log = console.log;
  console.log = () => {};
  await import('../../Scripts/reiniciar-datos-cifrados');
  await fin;
  console.log = log;
  (process as any).exit = realExit;

  assert.equal((await adminDb.collection('users').doc(A.owner.uid).collection('private').doc('mfa').get()).exists, false);
  assert.equal((await company.collection('config').doc('firma_certificado').get()).exists, false);
  const perfil = (await company.collection('config').doc('perfil_firma').get()).data()!;
  assert.equal(perfil.certificado_password, undefined);
  assert.equal(perfil.razon, 'X', 'lo demás del perfil se conserva');
  assert.equal((await company.collection('journal_entries').get()).size, asientosAntes);
});
