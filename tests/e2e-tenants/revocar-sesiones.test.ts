/** Revocación masiva de sesiones (punto 62): revisión sin cambios, alcance y efecto en las APIs. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { clearSessionCache } from '@/lib/session-guard';
import { revokeSessions } from '@/lib/session-revocation';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const revocados: string[] = [];
const auth = { revokeRefreshTokens: async (uid: string) => void revocados.push(uid) };
const db = adminDb as any;
const estado = async (t: { uid: string; sessionId: string }) =>
  (await adminDb.collection('users').doc(t.uid).collection('sessions').doc(t.sessionId).get()).data()?.status;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

test('sin confirmar solo cuenta y no cambia nada', async () => {
  const r = await revokeSessions({ db, auth, scope: { tipo: 'todos' }, aplicar: false, motivo: 'simulacro' });
  assert.ok(r.usuarios >= 4);
  assert.ok(r.sesionesActivas >= 4);
  assert.equal(r.sesionesRevocadas, 0);
  assert.equal(revocados.length, 0);
  assert.equal(await estado(A.owner), 'active');
});

test('por empresa revoca solo a sus usuarios y las APIs dejan de aceptar su sesión', async () => {
  const antes = await call('clientes/list', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(antes.status, 200, antes.text);

  const r = await revokeSessions({ db, auth, scope: { tipo: 'empresa', companyId: A.companyId }, aplicar: true, motivo: 'CF-2026-01' });
  assert.equal(r.errores.length, 0);
  assert.ok(r.sesionesRevocadas >= 2);
  assert.ok(revocados.includes(A.owner.uid) && revocados.includes(A.contador.uid));
  assert.ok(!revocados.includes(B.owner.uid));

  assert.equal(await estado(A.owner), 'revoked');
  assert.equal(await estado(B.owner), 'active');
  const sesion = (await adminDb.collection('users').doc(A.owner.uid).collection('sessions').doc(A.owner.sessionId).get()).data()!;
  assert.equal(sesion.revokedReason, 'revocacion_masiva: CF-2026-01');

  clearSessionCache();
  const despues = await call('clientes/list', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.notEqual(despues.status, 200);
  const otraEmpresa = await call('clientes/list', 'GET', { user: B.owner, query: { companyId: B.companyId } });
  assert.equal(otraEmpresa.status, 200, otraEmpresa.text);
});

test('una sesión sin estado cuenta como activa y las ya revocadas no se tocan', async () => {
  const sessions = adminDb.collection('users').doc(B.contador.uid).collection('sessions');
  await sessions.doc('sin-estado').set({ lastSeenAt: new Date() });
  await sessions.doc('vieja').set({ status: 'expired', revokedReason: 'original' });
  await revokeSessions({ db, auth, scope: { tipo: 'usuario', uid: B.contador.uid }, aplicar: true, motivo: 'prueba' });
  assert.equal((await sessions.doc('sin-estado').get()).data()?.status, 'revoked');
  assert.equal((await sessions.doc('vieja').get()).data()?.revokedReason, 'original');
});
