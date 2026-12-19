/** Vista para estudios contables (ítem 52) por la ruta real: solo empresas donde la persona es miembro. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { previousPeriod } from '@/lib/portfolio';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const periodo = previousPeriod(hoyEcuador(new Date()));

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const cA = adminDb.collection('companies').doc(A.companyId);
  const cB = adminDb.collection('companies').doc(B.companyId);
  // El contador de A también lleva la contabilidad de B.
  await cB.collection('users').doc(A.contador.uid).set({ uid: A.contador.uid, email: A.contador.email, role: 'contador', status: 'active' });
  // Una empresa «C» que figura en su perfil pero donde NO es miembro, y otra donde su rol no aplica.
  await adminDb.collection('companies').doc('empresa-ajena').set({ companyName: 'Empresa Ajena', ruc: '1790099999001', plan: 'pro', status: 'active' });
  await adminDb.collection('companies').doc('empresa-rol-raro').set({ companyName: 'Rol raro', ruc: '1790088888001', plan: 'pro', status: 'active' });
  await adminDb.collection('companies').doc('empresa-rol-raro').collection('users').doc(A.contador.uid).set({ role: 'cliente', status: 'active' });
  await adminDb.collection('users').doc(A.contador.uid).set({ companyIds: [A.companyId, B.companyId, 'empresa-ajena', 'empresa-rol-raro'] }, { merge: true });

  await cA.collection('config').doc('perfil_firma').set({ obligado_contabilidad: true, certificado_verificado_at: '2026-12-01', fecha_vigencia: '2027-08-14' }, { merge: true });
  await cA.collection('facturas').doc('f-devuelta').set({ estadoSRI: 'DEVUELTA' });
  await cA.collection('facturas').doc('f-borrador').set({ estadoSRI: 'No enviado' });
  await cA.collection('facturas').doc('f-ok').set({ estadoSRI: 'AUTORIZADO' });
  await cA.collection('comprobantes_recibidos').doc('c1').set({ estado: 'nuevo' });
  await cA.collection('declaraciones_103').doc(periodo).set({ estado: 'declarado', pago: { entryId: 'x', anulado: false } });
  await cA.collection('journal_entries').doc('iva-liq').set({ status: 'POSTED', reference: { module: 'tributos-sri', operationId: `IVA-${periodo}-LIQ` }, createdAt: Timestamp.now() });
  // B con el plan vencido: no se leen sus datos.
  await cB.update({ planExpiresAt: Timestamp.fromDate(new Date(Date.now() - 3 * 86_400_000)) });
});

test('cartera: solo las empresas donde es miembro con rol permitido', async () => {
  const r = await call('estudio', 'GET', { user: A.contador });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.empresas.map((e: any) => e.id).sort(), [A.companyId, B.companyId].sort());
  assert.equal(r.json.total, 2);
  assert.ok(!JSON.stringify(r.json).includes('Empresa Ajena'));
});

test('estado de A: conteos, 104 generado y 103 pagado del mes anterior', async () => {
  const r = await call('estudio', 'GET', { user: A.contador });
  const a = r.json.empresas.find((e: any) => e.id === A.companyId);
  assert.equal(a.rol, 'Contador');
  assert.equal(a.iva.label, 'Generado');
  assert.equal(a.retenciones.label, 'Pagado');
  assert.ok(a.pendientes.includes('1 factura sin autorizar'));
  assert.ok(a.pendientes.includes('1 compra del SRI por importar'));
  assert.equal(a.firma.tone, 'ok');
  // La agenda cubre los próximos 30 días desde hoy: según la fecha puede no tener vencimientos de A.
  // Se comprueba que solo traiga empresas del contador y en orden de fecha (buildAgenda se prueba con fecha fija).
  const ids = new Set(r.json.empresas.map((e: any) => e.id));
  assert.ok(r.json.agenda.every((x: any) => ids.has(x.empresaId)));
  const fechas = r.json.agenda.map((x: any) => x.fecha);
  assert.deepEqual(fechas, [...fechas].sort());
});

test('plan vencido: B aparece sin datos y con aviso', async () => {
  const r = await call('estudio', 'GET', { user: A.contador });
  const b = r.json.empresas.find((e: any) => e.id === B.companyId);
  assert.equal(b.plan.tone, 'bad');
  assert.match(b.pendientes[0], /Plan vencido/);
  assert.ok(!r.json.agenda.some((x: any) => x.empresaId === B.companyId));
});

test('sin sesión no responde; un dueño con una sola empresa ve solo la suya', async () => {
  assert.equal((await call('estudio', 'GET', { user: null })).status, 401);
  const r = await call('estudio', 'GET', { user: B.owner });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.empresas.map((e: any) => e.id), [B.companyId]);
});
