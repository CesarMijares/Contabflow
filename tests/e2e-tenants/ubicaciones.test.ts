/** Ubicaciones de clientes (O-30): catálogo de la empresa y ubicación en la ficha. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { plantillaMayoristaTextil } from '@/lib/ubicaciones';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const cat = plantillaMayoristaTextil();
const pu = cat[5];
const guardar = (asociaciones: unknown, version: number, user = A.owner) => call('ubicaciones', 'PUT', { user, body: { companyId: A.companyId, asociaciones, version } });
const cliente = async (id: string) => (await adminDb.collection('companies').doc(A.companyId).collection('clientes').doc(id).get()).data()!;
const editar = (id: string, x: object) => call('clientes/[clientId]', 'PATCH', { user: A.owner, params: { clientId: id }, body: { companyId: A.companyId, nombre: 'Creaciones', ruc: '1804567891', tipoId: 'cedula', ...x } });
const ubicacion = { asociacionId: pu.id, pasilloId: pu.pasillos[2].id, bloque: 3, local: '213', referencia: '' };

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

test('el catálogo empieza vacío, se guarda con su orden y no lo toca otra empresa', async () => {
  const v = await call('ubicaciones', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.deepEqual(v.json, { asociaciones: [], version: 0 });
  assert.equal((await guardar(cat, 0, B.owner)).status, 403);
  const alReves = [...cat].reverse();
  assert.equal((await guardar(alReves, 0)).status, 200);
  assert.equal((await guardar(cat, 0)).status, 409, 'con una versión vieja no pisa los cambios');
  assert.equal((await guardar(cat, 1)).status, 200);
  assert.equal((await guardar([{ ...cat[0], nombre: '' }], 2)).status, 400);
});

test('el cliente guarda su ubicación, sin correo, y editar otros datos no la borra', async () => {
  const crear = (x: object) => call('clientes/create', 'POST', { user: A.owner, body: { companyId: A.companyId, nombre: 'Creaciones', ruc: '1804567891', tipoId: 'cedula', ...x } });
  assert.equal((await crear({ ubicacion: { ...ubicacion, bloque: 4 } })).status, 400);
  const r = await crear({ ubicacion });
  assert.equal(r.status, 200, r.text);
  const id = r.json.clientId;
  assert.deepEqual((await cliente(id)).ubicacion, ubicacion);
  assert.equal((await editar(id, { telefono: '099' })).status, 200);
  assert.deepEqual((await cliente(id)).ubicacion, ubicacion);

  const q = await guardar(cat.map((a) => (a.id === pu.id ? { ...a, pasillos: a.pasillos.map((p) => ({ ...p, bloques: 2 })) } : a)), 2);
  assert.equal(q.status, 409);
  assert.match(q.json.error, /hay 1 cliente ahí/);
  assert.equal((await editar(id, { ubicacion: null })).status, 200);
  assert.equal((await cliente(id)).ubicacion, null);
  assert.equal((await guardar(cat.filter((a) => a.id !== pu.id), 2)).status, 200);
});
