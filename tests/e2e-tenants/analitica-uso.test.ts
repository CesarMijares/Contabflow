/** Analítica de uso (ítem 58) por las rutas reales: registro, panel de administración y privacidad. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { dumpStore } from './fake-firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { deleteCompanyUsage, purgeOldUsage, recordUsage, resetUsageCachesForTests } from '@/lib/usage-admin';
import { call, createUser, type TestUser } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let jefe: TestUser;
const hoy = hoyEcuador(new Date());

function usageDocs() {
  const out: Record<string, any> = {};
  for (const [k, v] of dumpStore()) if (k.startsWith('usage_')) out[k] = v;
  return out;
}

before(async () => {
  process.env.ADMIN_PANEL_EMAILS = 'jefe@contabflow.test';
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  jefe = await createUser('jefe-uso', 'jefe@contabflow.test', { emailVerified: true });
  resetUsageCachesForTests();
});

test('solo un administrador de la plataforma ve el panel', async () => {
  assert.equal((await call('admin/uso', 'GET', {})).status, 401);
  const dueno = await call('admin/uso', 'GET', { user: A.owner });
  assert.equal(dueno.status, 403, dueno.text);
  const noVerificado = await createUser('jefe-falso', 'jefe@contabflow.test', { emailVerified: false });
  assert.equal((await call('admin/uso', 'GET', { user: noVerificado })).status, 403);
  assert.equal((await call('admin/uso', 'GET', { user: jefe, query: { periodo: '15' } })).status, 400);
  assert.equal((await call('admin/uso', 'GET', { user: jefe, query: { segmento: 'otro' } })).status, 400);
});

test('entrar a la app registra un ingreso por persona y por día', async () => {
  for (let i = 0; i < 3; i++) {
    const r = await call('app-shell', 'GET', { user: A.owner, query: { companyId: A.companyId } });
    assert.equal(r.status, 200, r.text);
  }
  await call('app-shell', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  const dia = (await adminDb.collection('usage_daily').doc(`${A.companyId}_${hoy}`).get()).data()!;
  assert.deepEqual([...dia.activeUsers].sort(), [A.owner.uid, A.contador.uid].sort());
  assert.ok((await adminDb.collection('usage_companies').doc(A.companyId).get()).data()?.lastActiveAt);
  // Un intruso de otra empresa no deja actividad en A.
  await call('app-shell', 'GET', { user: B.owner, query: { companyId: A.companyId } });
  const otra = (await adminDb.collection('usage_daily').doc(`${A.companyId}_${hoy}`).get()).data()!;
  assert.ok(!otra.activeUsers.includes(B.owner.uid));
});

test('declarar el 103 cuenta la acción y marca el hito una sola vez', async () => {
  const r = await call('tributos-sri/f103', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, periodo: '2026-11', accion: 'declarar', numeroFormulario: '871234567890', fecha: '2026-12-10' },
  });
  assert.equal(r.status, 200, r.text);
  const usoA = (await adminDb.collection('usage_companies').doc(A.companyId).get()).data()!;
  const primera = usoA.milestones.declaracion.toMillis();
  await recordUsage(A.companyId, 'declaracion_104');
  resetUsageCachesForTests();
  await recordUsage(A.companyId, 'declaracion_104', new Date(Date.now() + 86_400_000));
  const despues = (await adminDb.collection('usage_companies').doc(A.companyId).get()).data()!;
  assert.equal(despues.milestones.declaracion.toMillis(), primera, 'el hito conserva la primera fecha');
  const dia = (await adminDb.collection('usage_daily').doc(`${A.companyId}_${hoy}`).get()).data()!;
  assert.equal(dia.counts.declaracion_103, 1);
  assert.equal(dia.counts.declaracion_104, 1);
});

test('panel: ve las dos empresas con su salud, hitos y acciones', async () => {
  const r = await call('admin/uso', 'GET', { user: jefe, query: { periodo: '30' } });
  assert.equal(r.status, 200, r.text);
  const fila = r.json.filas.find((f: any) => f.companyId === A.companyId);
  assert.ok(fila, 'A aparece');
  assert.ok(r.json.filas.some((f: any) => f.companyId === B.companyId), 'B aparece');
  assert.equal(fila.lastActiveDay, hoy);
  assert.equal(fila.milestones.declaracion, hoy);
  assert.ok(fila.acciones >= 2);
  assert.ok(r.json.kpis.activas7 >= 1);
  assert.equal(fila.ownerEmail, A.owner.email);
  assert.equal(r.json.hayPiloto, false);
});

test('CSV con encabezados y una fila por empresa', async () => {
  const r = await call('admin/uso', 'GET', { user: jefe, query: { periodo: '30', formato: 'csv' } });
  assert.equal(r.status, 200);
  const lineas = r.text.replace(/^﻿/, '').split('\n');
  assert.ok(lineas[0].startsWith('Empresa;Plan;Origen'));
  assert.ok(lineas.length >= 3);
});

test('privacidad: la analítica no guarda RUC, nombres ni montos', () => {
  const texto = JSON.stringify(usageDocs());
  for (const t of [A, B]) {
    const fugas = t.markers.filter((m) => m !== t.companyId && texto.includes(m));
    assert.deepEqual(fugas, []);
  }
  assert.ok(!/\d{13}/.test(texto), 'ningún RUC');
});

test('se borra a los 13 meses y al borrar la empresa', async () => {
  await adminDb.collection('usage_daily').doc(`${B.companyId}_2024-01-01`).set({ companyId: B.companyId, day: '2024-01-01', counts: { pago: 1 } });
  assert.ok((await purgeOldUsage()) >= 1);
  assert.equal((await adminDb.collection('usage_daily').doc(`${B.companyId}_2024-01-01`).get()).exists, false);
  assert.equal((await adminDb.collection('usage_daily').doc(`${A.companyId}_${hoy}`).get()).exists, true, 'lo reciente se conserva');

  await deleteCompanyUsage(A.companyId);
  assert.deepEqual(Object.keys(usageDocs()).filter((k) => k.includes(A.companyId)), []);
});
