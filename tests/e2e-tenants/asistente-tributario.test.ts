/** Asistente tributario (p66) por la ruta real: permisos, cálculo en el servidor y lo que se guarda. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const cfg = (t: Tenant, doc: string) => adminDb.collection('companies').doc(t.companyId).collection('config').doc(doc);

// Cía. Ltda. con ingresos medianos de comercio y agente de retención.
const respuestas = {
  ruc: PERFIL_A.ruc, razonSocial: PERFIL_A.legalName, forma: 'ltda', rangoIngresos: 'hasta300', actividad: 'comercio',
  calificaciones: { agente: true, exportador: true }, resoluciones: { agente: 'NAC-DNCRASC20-00000001' },
};

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

test('sin confirmar que revisó el RUC no guarda nada', async () => {
  const r = await call('configuracion-fiscal/asistente', 'POST', { user: A.owner, body: { companyId: A.companyId, respuestas } });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.code, 'CONFIRMATION_REQUIRED');
  assert.equal((await cfg(A, 'perfil_tributario').get()).exists, false);
});

test('guarda lo que calcula el servidor, aunque el navegador mande otra cosa', async () => {
  await cfg(A, 'perfil_firma').set({ ruc: '' }, { merge: true });
  const r = await call('configuracion-fiscal/asistente', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, confirmado: true, respuestas: { ...respuestas, regimen: 'np', obligaciones: { negocio_popular: true } } },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.regimen.id, 'emp');
  const ob = (await cfg(A, 'obligaciones').get()).data()!;
  assert.equal(ob.contribuyente_rimpe, true);
  assert.equal(ob.negocio_popular, false, 'una sociedad nunca queda como Negocio Popular');
  assert.equal(ob.obligado_contabilidad, true);
  assert.equal(ob.agente_retencion, true);
  assert.equal(ob.agente_retencion_resolucion, 'NAC-DNCRASC20-00000001');
  const perfil = (await cfg(A, 'perfil_tributario').get()).data()!;
  assert.equal(perfil.categoria, 'sociedad');
  assert.equal(perfil.regimenSugerido, 'emp');
  assert.deepEqual(perfil.calificaciones, { agente: true, exportador: true });
  assert.equal(perfil.confirmadoPor, A.owner.uid);
  const firma = (await cfg(A, 'perfil_firma').get()).data()!;
  assert.equal(firma.ruc, PERFIL_A.ruc, 'el RUC se guarda si no había uno');

  const g = await call('configuracion-fiscal/asistente', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(g.status, 200, g.text);
  assert.equal(g.json.rucBloqueado, true);
  assert.equal(g.json.perfil.forma, 'ltda');
});

test('no cambia un RUC ya guardado en Configuración fiscal', async () => {
  const r = await call('configuracion-fiscal/asistente', 'POST', {
    user: A.owner, body: { companyId: A.companyId, confirmado: true, respuestas: { ...respuestas, ruc: '1791111111001' } },
  });
  assert.equal(r.status, 409, r.text);
  assert.equal(r.json.code, 'RUC_MISMATCH');
  assert.equal((await cfg(A, 'perfil_firma').get()).data()!.ruc, PERFIL_A.ruc);
});

test('respuestas imposibles: forma jurídica de persona natural con RUC de sociedad', async () => {
  const r = await call('configuracion-fiscal/asistente', 'POST', {
    user: A.owner, body: { companyId: A.companyId, confirmado: true, respuestas: { ...respuestas, forma: 'pn-actividad' } },
  });
  assert.equal(r.status, 400, r.text);
  assert.match(r.json.error, /forma jurídica/);
});

test('el contador puede usarlo; otra empresa no', async () => {
  const contador = await call('configuracion-fiscal/asistente', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(contador.status, 200, contador.text);
  const ajeno = await call('configuracion-fiscal/asistente', 'POST', {
    user: B.owner, body: { companyId: A.companyId, confirmado: true, respuestas },
  });
  assert.equal(ajeno.status, 403, ajeno.text);
  const lectura = await call('configuracion-fiscal/asistente', 'GET', { user: B.owner, query: { companyId: A.companyId } });
  assert.equal(lectura.status, 403);
});
