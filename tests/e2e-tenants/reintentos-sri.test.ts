/** Cola de reintentos del SRI: facturas sin respuesta se reenvían solas con el mismo XML. */
process.env.MFA_ENFORCE = 'false';
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import {
  SRI_RETRY_BACKOFF_MINUTES,
  processSriRetryQueue,
  scheduleSriRetry,
  syncSriRetryAfterEmission,
} from '@/lib/sri-retry-queue';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

let A: Tenant;
let facturaId: string;
before(async () => {
  A = await seedTenant(PERFIL_A);
  facturaId = A.ids.facturas[11];
});

const company = () => adminDb.collection('companies').doc(A.companyId);
const factura = () => company().collection('facturas').doc(facturaId);
const cola = () => adminDb.collection('sri_retry_queue').doc(`${A.companyId}__${facturaId}`);
const MIN = 60_000;

type Envio = { signedXml: string; accessKey: string; environment: string };
function sriFalso(respuestas: Array<Record<string, any>>) {
  const envios: Envio[] = [];
  const send = (async (args: Envio) => {
    envios.push(args);
    return respuestas[Math.min(envios.length - 1, respuestas.length - 1)];
  }) as any;
  return { send, envios };
}
const sinConexion = { ok: false, estado: 'SIN_CONEXION', mensajes: ['timeout'], rawRecepcion: '' };
const autorizada = {
  ok: true,
  estado: 'AUTORIZADO',
  mensajes: [],
  numeroAutorizacion: '0412202601179999999900110010010000000011234567810',
  fechaAutorizacion: '2026-12-04T10:00:00-05:00',
  xmlAutorizado: '<autorizacion/>',
  rawRecepcion: '',
};

beforeEach(async () => {
  await factura().set(
    {
      numero: '001-001-000000011',
      estado: 'Borrador',
      estadoSRI: 'SIN_CONEXION',
      claveAcceso: '0412202601179999999900110010010000000011234567810',
      xmlFirmado: '<factura firmada/>',
      sriRequiereRevision: false,
    },
    { merge: true }
  );
  await cola().delete();
  const avisos = await company().collection('notifications').get();
  for (const d of avisos.docs) await d.ref.delete();
});

test('al quedar sin respuesta entra a la cola y se reintenta con el MISMO XML y clave', async () => {
  const t0 = Date.now();
  await syncSriRetryAfterEmission(A.companyId, facturaId, 'SIN_CONEXION');
  const enCola = (await cola().get()).data()!;
  assert.equal(enCola.attempts, 0);
  assert.equal((enCola.nextAttemptAt as Timestamp).toMillis() >= t0 + 5 * MIN - 1000, true);

  // Antes de tiempo no se procesa.
  const sri = sriFalso([autorizada]);
  const temprano = await processSriRetryQueue({ now: t0, send: sri.send });
  assert.equal(temprano.procesadas, 0);

  const r = await processSriRetryQueue({ now: t0 + 6 * MIN, send: sri.send });
  assert.equal(r.resultados.autorizada, 1);
  assert.equal(sri.envios[0].signedXml, '<factura firmada/>');
  assert.equal(sri.envios[0].accessKey, '0412202601179999999900110010010000000011234567810');
  const f = (await factura().get()).data()!;
  assert.equal(f.estadoSRI, 'AUTORIZADO');
  assert.equal(f.estado, 'Emitida');
  assert.equal(f.sriReintento, undefined);
  assert.equal((await cola().get()).exists, false);
});

test('si sigue sin respuesta se reprograma con espera creciente', async () => {
  const t0 = Date.now();
  await scheduleSriRetry(A.companyId, facturaId, { attempts: 0, estado: 'SIN_CONEXION', now: t0 });
  const sri = sriFalso([sinConexion]);
  await processSriRetryQueue({ now: t0 + 6 * MIN, send: sri.send });
  const enCola = (await cola().get()).data()!;
  assert.equal(enCola.attempts, 1);
  assert.equal((enCola.nextAttemptAt as Timestamp).toMillis(), t0 + 6 * MIN + SRI_RETRY_BACKOFF_MINUTES[1] * MIN);
  assert.equal((await factura().get()).data()!.sriReintento.intentos, 1);
});

test('un rechazo del SRI sale de la cola y avisa a la empresa', async () => {
  const t0 = Date.now();
  await scheduleSriRetry(A.companyId, facturaId, { now: t0 });
  const sri = sriFalso([{ ok: false, estado: 'DEVUELTA', mensajes: ['35 ARCHIVO NO CUMPLE ESTRUCTURA'], rawRecepcion: '' }]);
  const r = await processSriRetryQueue({ now: t0 + 6 * MIN, send: sri.send });
  assert.equal(r.resultados.rechazada, 1);
  assert.equal((await cola().get()).exists, false);
  const avisos = await company().collection('notifications').get();
  assert.equal(avisos.size, 1);
  assert.match(avisos.docs[0].data().title, /no autorizó/);
});

test('tras el último intento queda "requiere revisión" y se avisa', async () => {
  const t0 = Date.now();
  await scheduleSriRetry(A.companyId, facturaId, { attempts: SRI_RETRY_BACKOFF_MINUTES.length - 1, now: t0 });
  const sri = sriFalso([sinConexion]);
  const r = await processSriRetryQueue({ now: t0 + 2 * 24 * 60 * MIN, send: sri.send });
  assert.equal(r.resultados.agotada, 1);
  assert.equal((await factura().get()).data()!.sriRequiereRevision, true);
  assert.equal((await cola().get()).exists, false);
  assert.equal((await company().collection('notifications').get()).size, 1);
});

test('si la factura ya se autorizó a mano, se descarta sin llamar al SRI', async () => {
  const t0 = Date.now();
  await scheduleSriRetry(A.companyId, facturaId, { now: t0 });
  await factura().set({ estadoSRI: 'AUTORIZADO' }, { merge: true });
  const sri = sriFalso([autorizada]);
  const r = await processSriRetryQueue({ now: t0 + 6 * MIN, send: sri.send });
  assert.equal(r.resultados.descartada, 1);
  assert.equal(sri.envios.length, 0);
});

test('dos ejecuciones simultáneas no envían la misma factura dos veces', async () => {
  const t0 = Date.now();
  await scheduleSriRetry(A.companyId, facturaId, { now: t0 });
  const sri = sriFalso([sinConexion]);
  await Promise.all([
    processSriRetryQueue({ now: t0 + 6 * MIN, send: sri.send }),
    processSriRetryQueue({ now: t0 + 6 * MIN, send: sri.send }),
  ]);
  assert.equal(sri.envios.length, 1);
});

test('la ruta programada exige CRON_SECRET (falla cerrada)', async () => {
  delete process.env.CRON_SECRET;
  assert.equal((await call('cron/sri-reintentos', 'GET', { headers: { authorization: 'Bearer x' } })).status, 401);
  process.env.CRON_SECRET = 'a'.repeat(40);
  assert.equal((await call('cron/sri-reintentos', 'GET', { headers: { authorization: 'Bearer malo' } })).status, 401);
  assert.equal((await call('cron/sri-reintentos', 'GET', { user: A.owner })).status, 401);
  const r = await call('cron/sri-reintentos', 'GET', { headers: { authorization: `Bearer ${'a'.repeat(40)}` } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  delete process.env.CRON_SECRET;
});
