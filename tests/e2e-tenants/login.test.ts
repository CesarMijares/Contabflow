/**
 * Control de entrada: correo verificado, usuario registrado, empresa válida, plan vigente,
 * cupos de usuarios por plan y enlaces de invitación visibles solo para dueño/admin.
 */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb, users } from '@/lib/firebase-admin';
import { call, createUser } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const login = (user: Parameters<typeof call>[2]['user']) => call('auth/profile', 'POST', { user, body: { action: 'mark-login' } });

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

test('usuario registrado, verificado y con plan vigente entra normal', async () => {
  const r = await login(A.owner);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.access.mode, 'full');
  assert.equal(r.json.access.companyId, A.companyId);
});

test('correo sin verificar: no entra ni usa rutas de datos', async () => {
  const u = await createUser('sin-verificar', 'sin.verificar@x.test', { emailVerified: false });
  const r = await login(u);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'EMAIL_NOT_VERIFIED');
  const datos = await call('company/list', 'GET', { user: u });
  assert.equal(datos.status, 403);
  assert.equal(datos.json.code, 'EMAIL_NOT_VERIFIED');
});

test('Google con correo no registrado: se niega y se borra la cuenta vacía', async () => {
  const g = await createUser('google-nuevo', 'nuevo@gmail.test', { provider: 'google.com', withProfile: false });
  const r = await login(g);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'NOT_REGISTERED');
  assert.equal(users.has('google-nuevo'), false, 'la cuenta vacía de Firebase se borra');
});

test('Google no registrado tampoco puede crearse el perfil por la API', async () => {
  const g = await createUser('google-api', 'api@gmail.test', { provider: 'google.com', withProfile: false });
  const r = await call('auth/profile', 'POST', { user: g, body: { action: 'create', name: 'X' } });
  assert.equal(r.status, 403);
  assert.equal((await adminDb.collection('users').doc('google-api').get()).exists, false);
});

test('una cuenta de Google vieja sin perfil no se borra (puede ser de otro flujo), pero no entra', async () => {
  const g = await createUser('google-viejo', 'viejo@gmail.test', { provider: 'google.com', withProfile: false, createdAt: Date.now() - 86400_000 });
  const r = await login(g);
  assert.equal(r.status, 403);
  assert.equal(users.has('google-viejo'), true);
});

test('registrado sin empresas = alta de empresa (onboarding)', async () => {
  const u = await createUser('recien', 'recien@x.test');
  const r = await login(u);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.access.mode, 'onboarding');
});

test('plan vencido: el dueño entra solo a renovar; el contador no entra', async () => {
  await adminDb.collection('companies').doc(A.companyId).update({ planExpiresAt: Timestamp.fromMillis(Date.now() - 86400_000) });
  const dueno = await login(A.owner);
  assert.equal(dueno.status, 200, dueno.text);
  assert.equal(dueno.json.access.mode, 'renew');
  const contador = await login(A.contador);
  assert.equal(contador.status, 402);
  assert.equal(contador.json.code, 'PLAN_EXPIRED');
  assert.match(contador.json.error, /Ferretería Andina Alfa/);
});

test('si tiene otra empresa con plan vigente, entra a esa y se cambia la empresa activa', async () => {
  await adminDb.collection('companies').doc(B.companyId).collection('users').doc(A.contador.uid).set({ role: 'contador', status: 'active' });
  await adminDb.collection('users').doc(A.contador.uid).set({ companyIds: [A.companyId, B.companyId] }, { merge: true });
  const r = await login(A.contador);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.access.mode, 'full');
  assert.equal(r.json.access.companyId, B.companyId);
  assert.equal((await adminDb.collection('users').doc(A.contador.uid).get()).data()?.activeCompanyId, B.companyId);
  await adminDb.collection('companies').doc(A.companyId).update({ planExpiresAt: Timestamp.fromDate(new Date('2027-12-31')) });
});

test('usuario desactivado no entra', async () => {
  const u = await createUser('inactivo', 'inactivo@x.test');
  await adminDb.collection('users').doc(u.uid).set({ status: 'inactive' }, { merge: true });
  const r = await login(u);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'USER_INACTIVE');
});

test('cupos por plan: en trial (2 usuarios) no se puede invitar a un tercero', async () => {
  await adminDb.collection('companies').doc(B.companyId).update({ plan: 'trial' });
  // B tiene dueño + contador B + contador A (agregado arriba) = 3 > 2
  const r = await call('company/users', 'POST', { user: B.owner, body: { companyId: B.companyId, email: 'tercero@x.test', role: 'accountant' } });
  assert.equal(r.status, 402, r.text);
  assert.equal(r.json.code, 'PLAN_USER_LIMIT');
  const lista = await call('company/users', 'GET', { user: B.owner, query: { companyId: B.companyId } });
  assert.equal(lista.json.seats.limit, 2);
  assert.equal(lista.json.seats.used, 3);
  await adminDb.collection('companies').doc(B.companyId).update({ plan: 'pro' });
  const ok = await call('company/users', 'POST', { user: B.owner, body: { companyId: B.companyId, email: 'cuarto@x.test', role: 'accountant' } });
  assert.equal(ok.status, 200, ok.text);
});

test('M-02: los enlaces de invitación no se devuelven al listar miembros', async () => {
  const dueno = await call('company/users', 'GET', { user: B.owner, query: { companyId: B.companyId } });
  const invitado = dueno.json.members.find((m: any) => m.email === 'cuarto@x.test');
  assert.equal(invitado.passwordResetLink, null);
  assert.equal(invitado.invitationLink, null);
  const contador = await call('company/users', 'GET', { user: B.contador, query: { companyId: B.companyId } });
  const visto = contador.json.members.find((m: any) => m.email === 'cuarto@x.test');
  assert.equal(visto.passwordResetLink, null);
  assert.equal(visto.invitationLink, null);
});

test('H-01: cuenta con contraseña y sin perfil (registro cortado) entra al alta y queda con su perfil', async () => {
  const u = await createUser('registro-cortado', 'cortado@x.test', { provider: 'password', withProfile: false });
  // El perfil y el control de entrada se piden a la vez, como hace el navegador.
  const [r, creado] = await Promise.all([login(u), call('auth/profile', 'POST', { user: u, body: { action: 'create', name: 'Ana' } })]);
  assert.equal(r.status, 200, r.text);
  assert.equal(creado.status, 200, creado.text);
  assert.equal(r.json.access.mode, 'onboarding');
  const perfil = (await adminDb.collection('users').doc('registro-cortado').get()).data()!;
  assert.equal(perfil.email, 'cortado@x.test');
  assert.deepEqual(perfil.companyIds, []);

  // Sin confirmar el correo no se crea nada.
  const sin = await createUser('cortado-sin-verificar', 'sv@x.test', { provider: 'password', withProfile: false, emailVerified: false });
  assert.equal((await login(sin)).json.code, 'EMAIL_NOT_VERIFIED');
  assert.equal((await adminDb.collection('users').doc('cortado-sin-verificar').get()).exists, false);
});
