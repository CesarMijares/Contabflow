/** Cambio controlado de ambiente SRI (pruebas ↔ producción) y reglas del secuencial. */
process.env.MFA_ENFORCE = 'false';
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { ambienteDeClave } from '@/lib/sri-environment';
import { processSriRetryQueue, scheduleSriRetry } from '@/lib/sri-retry-queue';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

let A: Tenant;
before(async () => {
  A = await seedTenant(PERFIL_A);
});

const company = () => adminDb.collection('companies').doc(A.companyId);
const firmaRef = () => company().collection('config').doc('perfil_firma');
// Clave de 49 dígitos; el dígito 24 es el ambiente (1 pruebas, 2 producción).
// fecha(8) tipo(2) RUC(13) ambiente(1) serie(6) secuencial(9) código(8) tipo emisión(1) dígito(1)
const clave = (ambiente: '1' | '2') => `04122026011790000000001${ambiente}001001000000011123456781` + '0';

const FIRMA_COMPLETA = {
  ruc: A_RUC(),
  razon_social: 'Ferretería Andina Alfa S.A.',
  direccion_matriz: 'Av. Principal 123',
  direccion_establecimiento: 'Av. Principal 123',
  codigo_establecimiento: '001',
  punto_emision: '001',
  tipo_firma: 'archivo',
};
function A_RUC() {
  return '1790000000001';
}

async function guardar(user: 'owner' | 'contador', payload: Record<string, unknown>) {
  return call('configuracion-fiscal/save', 'POST', {
    user: user === 'owner' ? A.owner : A.contador,
    body: { companyId: A.companyId, section: 'firma', payload: { ...FIRMA_COMPLETA, ...payload } },
  });
}

beforeEach(async () => {
  await firmaRef().set({
    ...FIRMA_COMPLETA,
    ambiente: 'pruebas',
    secuencial_actual: 40,
    certificado_verificado_at: new Date().toISOString(),
    fecha_vigencia: '2099-12-31',
  });
  const autorizadas = await company().collection('facturas').where('estadoSRI', '==', 'AUTORIZADO').get();
  for (const d of autorizadas.docs) await d.ref.set({ estadoSRI: 'No enviado' }, { merge: true });
});

async function autorizarUnaEnPruebas() {
  await company().collection('facturas').doc(A.ids.facturas[0]).set(
    { estadoSRI: 'AUTORIZADO', claveAcceso: clave('1') },
    { merge: true }
  );
}

test('la clave de acceso dice en qué ambiente se firmó', () => {
  assert.equal(clave('1').length, 49);
  assert.equal(ambienteDeClave(clave('1')), 'pruebas');
  assert.equal(ambienteDeClave(clave('2')), 'produccion');
  assert.equal(ambienteDeClave('123'), null);
});

test('un contador no puede cambiar de ambiente', async () => {
  await autorizarUnaEnPruebas();
  const r = await guardar('contador', { ambiente: 'produccion', confirmacion_ambiente: A_RUC() });
  assert.equal(r.status, 403, r.text);
  assert.equal(r.json.code ?? 'AMBIENTE_SOLO_ADMIN', 'AMBIENTE_SOLO_ADMIN');
  assert.equal((await firmaRef().get()).data()!.ambiente, 'pruebas');
});

test('el dueño debe confirmar escribiendo el RUC', async () => {
  await autorizarUnaEnPruebas();
  const sin = await guardar('owner', { ambiente: 'produccion' });
  assert.equal(sin.status, 400);
  assert.match(sin.json.error, /RUC/);
  const mal = await guardar('owner', { ambiente: 'produccion', confirmacion_ambiente: '1790000000999' });
  assert.equal(mal.status, 400);
});

test('sin una factura autorizada en pruebas ni firma vigente no pasa a producción', async () => {
  await firmaRef().set({ fecha_vigencia: '2020-01-01' }, { merge: true });
  const r = await guardar('owner', { ambiente: 'produccion', confirmacion_ambiente: A_RUC() });
  assert.equal(r.status, 400, r.text);
  assert.match(r.json.error, /firma electrónica vigente/);
  assert.match(r.json.error, /AUTORIZADA en el ambiente de pruebas/);
});

test('con todo listo pasa a producción, avisa y cada ambiente guarda su secuencial', async () => {
  await autorizarUnaEnPruebas();
  const r = await guardar('owner', { ambiente: 'produccion', confirmacion_ambiente: A_RUC() });
  assert.equal(r.status, 200, r.text);
  const f = (await firmaRef().get()).data()!;
  assert.equal(f.ambiente, 'produccion');
  assert.equal(f.secuencial_actual, 0);
  assert.deepEqual(f.secuencial_por_ambiente, { pruebas: 40, produccion: 0 });
  assert.equal(f.ambiente_cambiado_por, A.owner.uid);
  const avisos = (await company().collection('notifications').get()).docs.map((d) => d.data().title);
  assert.ok(avisos.some((t) => /PRODUCCIÓN/.test(t)));

  // Al volver a pruebas no puede reutilizar números ya usados allí.
  const bajar = await guardar('owner', { ambiente: 'pruebas', confirmacion_ambiente: A_RUC(), secuencial_actual: 10 });
  assert.equal(bajar.status, 400);
  assert.match(bajar.json.error, /no puede bajar de 40/);
  const volver = await guardar('owner', { ambiente: 'pruebas', confirmacion_ambiente: A_RUC() });
  assert.equal(volver.status, 200, volver.text);
  assert.equal((await firmaRef().get()).data()!.secuencial_actual, 40);
});

test('dentro del mismo ambiente el secuencial solo sube, y solo lo ajusta el dueño o un admin', async () => {
  const bajar = await guardar('owner', { secuencial_actual: 39 });
  assert.equal(bajar.status, 400);
  const contador = await guardar('contador', { secuencial_actual: 50 });
  assert.equal(contador.status, 403);
  const dueno = await guardar('owner', { secuencial_actual: 50 });
  assert.equal(dueno.status, 200, dueno.text);
  // Guardar sin tocar el secuencial (el formulario no lo envía) lo conserva.
  const sinTocar = await guardar('contador', { razon_social: 'Ferretería Andina Alfa' });
  assert.equal(sinTocar.status, 200, sinTocar.text);
  assert.equal((await firmaRef().get()).data()!.secuencial_actual, 50);
});

test('el cliente no puede escribir directo el historial de secuenciales', async () => {
  const r = await guardar('owner', { secuencial_por_ambiente: { pruebas: 0, produccion: 0 } });
  assert.equal(r.status, 200, r.text);
  assert.equal((await firmaRef().get()).data()!.secuencial_por_ambiente.pruebas, 40);
});

test('un reintento va al ambiente de la clave aunque la empresa ya esté en producción', async () => {
  const facturaId = A.ids.facturas[5];
  await company().collection('facturas').doc(facturaId).set(
    { estadoSRI: 'SIN_CONEXION', claveAcceso: clave('1'), xmlFirmado: '<x/>', numero: '001-001-000000041' },
    { merge: true }
  );
  await firmaRef().set({ ambiente: 'produccion' }, { merge: true });
  const t0 = Date.now();
  await scheduleSriRetry(A.companyId, facturaId, { now: t0 });
  const ambientes: string[] = [];
  await processSriRetryQueue({
    now: t0 + 10 * 60_000,
    send: (async (args: { environment: string }) => {
      ambientes.push(args.environment);
      return { ok: false, estado: 'SIN_CONEXION', mensajes: [], rawRecepcion: '' };
    }) as any,
  });
  assert.deepEqual(ambientes, ['pruebas']);
});

test('H-11: guardar la firma con nombre y RUC vacíos conserva los de la empresa', async () => {
  await company().set({ ruc: A_RUC(), legalName: 'Ferretería Andina Alfa S.A.', name: 'Ferretería Andina', sriIssuer: { nombre_comercial: 'Ferretería Andina' } }, { merge: true });
  await firmaRef().set({ nombre_comercial: 'Ferretería Andina' }, { merge: true });
  const r = await guardar('owner', { ruc: '', razon_social: '', nombre_comercial: '', direccion_matriz: '' });
  assert.equal(r.status, 200, r.text);
  const empresa = (await company().get()).data()!;
  assert.equal(empresa.ruc, A_RUC());
  assert.equal(empresa.legalName, 'Ferretería Andina Alfa S.A.');
  assert.equal(empresa.name, 'Ferretería Andina');
  assert.equal(empresa.direccion, 'Av. Principal 123');
  const firma = (await firmaRef().get()).data()!;
  assert.equal(firma.ruc, A_RUC());
  assert.equal(firma.razon_social, 'Ferretería Andina Alfa S.A.');
});

test('H-07: la numeración de cada comprobante se fija por ambiente, solo sube y solo la cambia dueño o admin', async () => {
  const poner = (user: Tenant['owner'], ambiente: string, ultimos: Record<string, unknown>) =>
    call('configuracion-fiscal/secuenciales', 'POST', { user, body: { companyId: A.companyId, ambiente, ultimos } });
  assert.equal((await poner(A.contador, 'pruebas', { retencion: 300 })).status, 403);

  const r = await poner(A.owner, 'pruebas', { retencion: 300, nota_credito: '20', factura: 130 });
  assert.equal(r.status, 200, r.text);
  const f = (await firmaRef().get()).data()!;
  assert.equal(f.secuencial_ret_por_ambiente.pruebas, 300);
  assert.equal(f.secuencial_nc_por_ambiente.pruebas, 20);
  assert.equal(f.secuencial_actual, 130);
  assert.equal(f.secuencial_por_ambiente.pruebas, 130);

  // Un error en un número no guarda ninguno.
  const baja = await poner(A.owner, 'pruebas', { retencion: 299, nota_debito: 8 });
  assert.equal(baja.status, 400);
  assert.match(baja.json.error, /Retención: No puede bajar de 300/);
  assert.equal((await firmaRef().get()).data()!.secuencial_nd_por_ambiente?.pruebas ?? 0, 0);

  // Producción se prepara aparte, sin tocar el ambiente activo.
  assert.equal((await poner(A.owner, 'produccion', { factura: 5000, retencion: 900 })).status, 200);
  const g = await call('configuracion-fiscal/secuenciales', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(g.status, 200, g.text);
  assert.equal(g.json.puedeEditar, false);
  assert.equal(g.json.secuenciales.produccion.factura, 5000);
  assert.equal(g.json.secuenciales.pruebas.factura, 130);
  assert.equal(g.json.secuenciales.pruebas.retencion, 300);
  assert.equal(g.json.historial.length, 5);
});
