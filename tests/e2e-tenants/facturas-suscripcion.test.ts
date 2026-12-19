/**
 * Facturas propias de ContabFlow por cada suscripción cobrada (punto 33):
 * borrador en la empresa emisora, sin duplicados, pendientes anotados y
 * compatibilidad con el flujo normal de emisión al SRI.
 */
process.env.MFA_ENFORCE = 'false';
process.env.FIRMA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { setSriSendForTests } from '@/lib/sri';
import { setEmailTransportForTests } from '@/lib/email';
import { encryptSecret } from '@/lib/secret-box';
import { FIRESTORE_CERT_MARKER, encryptCertificate } from '@/lib/sri-certificate';
import { BILLING_PLANS } from '@/lib/billing';
import {
  PLATFORM_BILLING_LEDGER,
  createSubscriptionInvoiceDraft,
  createSubscriptionInvoiceDraftSafely,
  ledgerId,
  splitIvaIncluded,
  type SubscriptionCharge,
} from '@/lib/platform-billing';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { makeP12 } from '../p12-helper';

/** A = empresa emisora (ContabFlow); B = empresa que paga la suscripción. */
let A: Tenant;
let B: Tenant;
const emisor = () => adminDb.collection('companies').doc(A.companyId);
const env = () => ({ PLATFORM_BILLING_COMPANY_ID: A.companyId }) as NodeJS.ProcessEnv;

const cargo = (paymentId: string, extra: Partial<SubscriptionCharge> = {}): SubscriptionCharge => ({
  source: 'manual',
  paymentId,
  customerCompanyId: B.companyId,
  customerUserId: B.owner.uid,
  plan: 'pro',
  amount: 49.99,
  medio: 'transferencia',
  periodStart: new Date('2026-12-08T15:00:00Z'),
  periodEnd: new Date('2027-01-07T15:00:00Z'),
  reference: 'TRX-123',
  ...extra,
});

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const password = 'clave-prueba';
  await emisor().collection('config').doc('firma_certificado').set({ p12_cifrado: encryptCertificate(makeP12(password)) });
  await emisor().collection('config').doc('perfil_firma').set(
    {
      ambiente: 'pruebas',
      certificado_pathname: FIRESTORE_CERT_MARKER,
      certificado_password: encryptSecret(password),
      direccion_matriz: 'Av. Principal 123',
      direccion_establecimiento: 'Av. Principal 123',
      codigo_establecimiento: '001',
      punto_emision: '003',
      secuencial_actual: 0,
    },
    { merge: true }
  );
  setEmailTransportForTests(async () => ({ id: 're_x' }));
  setSriSendForTests((async (args: { signedXml: string; accessKey: string }) => ({
    ok: true,
    estado: 'AUTORIZADO',
    mensajes: [],
    numeroAutorizacion: args.accessKey,
    fechaAutorizacion: '2026-12-08T10:00:00-05:00',
    xmlAutorizado: `<autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${args.accessKey}</numeroAutorizacion><comprobante><![CDATA[${args.signedXml}]]></comprobante></autorizacion>`,
    rawRecepcion: '',
  })) as any);
});

after(() => {
  setSriSendForTests(null);
  setEmailTransportForTests(null);
});

test('el IVA incluido de cada plan cuadra al centavo con lo cobrado', () => {
  for (const plan of Object.values(BILLING_PLANS)) {
    if (plan.monthlyPrice <= 0) continue;
    const { base, iva, total } = splitIvaIncluded(plan.monthlyPrice);
    assert.equal(total, plan.monthlyPrice, plan.name);
    assert.equal(Math.round((base + iva) * 100), Math.round(plan.monthlyPrice * 100), plan.name);
    assert.equal(iva, Math.round(base * 15) / 100, `${plan.name}: IVA = base × 15 %`);
  }
});

test('sin empresa emisora configurada, el cobro queda anotado como pendiente', async () => {
  const r = await createSubscriptionInvoiceDraft(cargo('sin-emisor'), { env: {} as NodeJS.ProcessEnv });
  assert.equal(r.status, 'sin_emisor');
  const ledger = await adminDb.collection(PLATFORM_BILLING_LEDGER).doc(ledgerId('manual', 'sin-emisor')).get();
  assert.equal(ledger.data()?.status, 'sin_emisor');
  assert.equal(ledger.data()?.amount, 49.99);
});

test('crea el borrador en la empresa emisora con la empresa que pagó como cliente', async () => {
  const r = await createSubscriptionInvoiceDraft(cargo('pago-1'), { env: env() });
  assert.equal(r.status, 'creada');
  if (r.status !== 'creada') return;

  const factura = (await emisor().collection('facturas').doc(r.invoiceId).get()).data()!;
  assert.equal(factura.estado, 'Borrador');
  assert.equal(factura.estadoSRI, 'No enviado');
  assert.equal(factura.clienteIdentificacion, PERFIL_B.ruc);
  assert.equal(factura.clienteNombre, PERFIL_B.legalName);
  assert.equal(factura.clienteEmail, B.owner.email);
  assert.equal(factura.total, 49.99);
  assert.equal(Math.round((factura.subtotal + factura.ivaTotal) * 100), 4999);
  assert.equal(factura.items.length, 1);
  assert.equal(factura.items[0].tarifaIva, 15);
  assert.match(factura.items[0].descripcion, /plan Profesional, 30 días \(del 08\/12\/2026 al 07\/01\/2027\)/);
  assert.deepEqual(factura.pago, { condicion: 'contado', medio: 'transferencia', plazoDias: null });
  assert.equal(factura.suscripcion.customerCompanyId, B.companyId);

  const clientes = await emisor().collection('clientes').where('ruc', '==', PERFIL_B.ruc).get();
  assert.equal(clientes.size, 1);

  // La empresa que pagó no ve nada nuevo en sus propios datos.
  const enB = await adminDb.collection('companies').doc(B.companyId).collection('facturas').doc(r.invoiceId).get();
  assert.equal(enB.exists, false);
});

test('el mismo cobro confirmado dos veces no duplica la factura ni el cliente', async () => {
  const primera = await createSubscriptionInvoiceDraft(cargo('pago-2'), { env: env() });
  const segunda = await createSubscriptionInvoiceDraft(cargo('pago-2'), { env: env() });
  assert.equal(primera.status, 'creada');
  assert.equal(segunda.status, 'ya_existia');
  if (primera.status !== 'creada' || segunda.status !== 'ya_existia') return;
  assert.equal(segunda.invoiceId, primera.invoiceId);

  const deEsteCobro = (await emisor().collection('facturas').get()).docs.filter(
    (d) => d.data()?.suscripcion?.paymentId === 'pago-2'
  );
  assert.equal(deEsteCobro.length, 1);
  const clientes = await emisor().collection('clientes').where('ruc', '==', PERFIL_B.ruc).get();
  assert.equal(clientes.size, 1);
});

test('si a la empresa que pagó le faltan datos, se anota qué falta y no se crea factura', async () => {
  const sinRuc = adminDb.collection('companies').doc('empresa-sin-ruc');
  await sinRuc.set({ name: 'Sin RUC', ownerId: B.owner.uid });
  const r = await createSubscriptionInvoiceDraft(cargo('pago-3', { customerCompanyId: 'empresa-sin-ruc' }), { env: env() });
  assert.equal(r.status, 'datos_incompletos');
  if (r.status === 'datos_incompletos') assert.deepEqual(r.faltantes, ['RUC o cédula']);
  const ledger = await adminDb.collection(PLATFORM_BILLING_LEDGER).doc(ledgerId('manual', 'pago-3')).get();
  assert.equal(ledger.data()?.status, 'datos_incompletos');
});

test('la versión segura no lanza aunque falle Firestore', async () => {
  const r = await createSubscriptionInvoiceDraftSafely(cargo('', { customerCompanyId: '' }));
  assert.ok(r === null || r.status !== 'creada');
});

test('el borrador se emite al SRI con el flujo normal de facturación', async () => {
  const r = await createSubscriptionInvoiceDraft(cargo('pago-4', { source: 'datafast', medio: 'tarjeta_credito', amount: 19.99, plan: 'basic' }), {
    env: env(),
  });
  assert.equal(r.status, 'creada');
  if (r.status !== 'creada') return;

  const res = await call('facturacion/[invoiceId]/emitir', 'POST', {
    user: A.contador,
    params: { invoiceId: r.invoiceId },
    body: { companyId: A.companyId },
  });
  assert.equal(res.status, 200, res.text);

  const factura = (await emisor().collection('facturas').doc(r.invoiceId).get()).data()!;
  assert.equal(factura.estadoSRI, 'AUTORIZADO');
  assert.match(String(factura.numero), /^001-003-\d{9}$/);
  assert.equal(factura.total, 19.99);
});
