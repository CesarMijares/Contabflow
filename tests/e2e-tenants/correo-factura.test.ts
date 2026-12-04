/** Envío por correo del RIDE y el XML autorizado (Resend simulado). */
process.env.MFA_ENFORCE = 'false';
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { isAllowedRecipient, setEmailTransportForTests, type EmailTransport } from '@/lib/email';
import { sendInvoiceEmail, sendInvoiceEmailSafely } from '@/lib/invoice-email';
import { processSriRetryQueue, scheduleSriRetry } from '@/lib/sri-retry-queue';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
let facturaId: string;
const enviados: Parameters<EmailTransport>[0][] = [];
let fallar = false;

const CLAVE = '0412202601179000000000110010010000000411234567810';
const XML_AUTORIZADO = `<autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${CLAVE}</numeroAutorizacion><fechaAutorizacion>2026-12-04T10:00:00-05:00</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[<?xml version="1.0" encoding="UTF-8"?><factura id="comprobante" version="1.1.0"><infoTributaria><ambiente>1</ambiente><razonSocial>FERRETERIA ANDINA ALFA S.A.</razonSocial><ruc>1790000000001</ruc><claveAcceso>${CLAVE}</claveAcceso><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>000000041</secuencial><dirMatriz>Quito</dirMatriz></infoTributaria><infoFactura><fechaEmision>04/12/2026</fechaEmision><razonSocialComprador>Cliente <Prueba></razonSocialComprador><identificacionComprador>1712345678</identificacionComprador><totalSinImpuestos>20.00</totalSinImpuestos><totalDescuento>0.00</totalDescuento><importeTotal>23.00</importeTotal></infoFactura><detalles><detalle><codigoPrincipal>P1</codigoPrincipal><descripcion>Martillo</descripcion><cantidad>2</cantidad><precioUnitario>10.00</precioUnitario><descuento>0.00</descuento><precioTotalSinImpuesto>20.00</precioTotalSinImpuesto></detalle></detalles></factura>]]></comprobante></autorizacion>`;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  facturaId = A.ids.facturas[3];
  process.env.EMAIL_FROM = 'ContabFlow <facturas@iatalenthub.com>';
  process.env.VERCEL_ENV = 'preview';
  setEmailTransportForTests(async (message) => {
    if (fallar) throw new Error('Resend respondió 500');
    enviados.push(message);
    return { id: `re_${enviados.length}` };
  });
});
after(() => {
  setEmailTransportForTests(null);
  delete process.env.VERCEL_ENV;
});

const factura = () => adminDb.collection('companies').doc(A.companyId).collection('facturas').doc(facturaId);

beforeEach(async () => {
  enviados.length = 0;
  fallar = false;
  await factura().set(
    {
      estadoSRI: 'AUTORIZADO',
      xmlAutorizado: XML_AUTORIZADO,
      clienteEmail: 'pruebascontabflow+cliente@iatalenthub.com',
      correo: null,
    },
    { merge: true }
  );
});

test('fuera de producción solo se escribe a los correos permitidos', () => {
  const env = { VERCEL_ENV: 'preview' } as NodeJS.ProcessEnv;
  assert.equal(isAllowedRecipient('pruebascontabflow+basico-dueno@iatalenthub.com', env), true);
  assert.equal(isAllowedRecipient('PruebasContabflow@IATalentHub.com', env), true);
  assert.equal(isAllowedRecipient('cliente.real@gmail.com', env), false);
  assert.equal(isAllowedRecipient('pruebascontabflow+x@iatalenthub.com.evil.com', env), false);
  assert.equal(isAllowedRecipient('cliente.real@gmail.com', { VERCEL_ENV: 'production' } as NodeJS.ProcessEnv), true);
});

test('envía RIDE y XML al cliente y no repite el envío automático', async () => {
  const r = await sendInvoiceEmail(A.companyId, facturaId);
  assert.equal(r.status, 'sent');
  assert.equal(enviados.length, 1);
  const m = enviados[0];
  assert.equal(m.to, 'pruebascontabflow+cliente@iatalenthub.com');
  assert.match(m.subject, /Factura 001-001-000000041/);
  assert.equal(m.attachments?.length, 2);
  assert.equal(Buffer.from(m.attachments![0].content as Uint8Array).subarray(0, 4).toString(), '%PDF');
  assert.match(Buffer.from(m.attachments![1].content as Uint8Array).toString(), /<autorizacion>/);
  assert.ok(!m.html.includes('<Prueba>'), 'el nombre del comprador va escapado en el HTML');
  assert.ok(m.idempotencyKey);
  assert.equal((await factura().get()).data()!.correo.estado, 'enviado');

  const otra = await sendInvoiceEmail(A.companyId, facturaId);
  assert.equal(otra.status, 'skipped');
  assert.equal(enviados.length, 1);
});

test('no envía si la factura no está autorizada ni a correos no permitidos en staging', async () => {
  await factura().set({ estadoSRI: 'PENDIENTE' }, { merge: true });
  assert.equal((await sendInvoiceEmail(A.companyId, facturaId)).status, 'skipped');
  await factura().set({ estadoSRI: 'AUTORIZADO', clienteEmail: 'cliente.real@gmail.com' }, { merge: true });
  const r = await sendInvoiceEmail(A.companyId, facturaId);
  assert.equal(r.status, 'skipped');
  assert.equal(enviados.length, 0);
  assert.equal((await factura().get()).data()!.correo.estado, 'omitido');
});

test('si el proveedor falla, queda registrado y no lanza', async () => {
  fallar = true;
  const r = await sendInvoiceEmailSafely(A.companyId, facturaId);
  assert.equal(r.status, 'error');
  assert.equal((await factura().get()).data()!.correo.estado, 'error');
});

test('reenvío manual a otro correo; validaciones y aislamiento entre empresas', async () => {
  await sendInvoiceEmail(A.companyId, facturaId);
  const reenvio = await call(`facturacion/[invoiceId]/enviar-correo`, 'POST', {
    user: A.contador,
    params: { invoiceId: facturaId },
    body: { companyId: A.companyId, to: 'pruebascontabflow+contador@iatalenthub.com' },
  });
  assert.equal(reenvio.status, 200, reenvio.text);
  assert.equal(enviados.length, 2);
  assert.equal(enviados[1].to, 'pruebascontabflow+contador@iatalenthub.com');

  const malo = await call(`facturacion/[invoiceId]/enviar-correo`, 'POST', {
    user: A.contador,
    params: { invoiceId: facturaId },
    body: { companyId: A.companyId, to: 'no-es-correo' },
  });
  assert.equal(malo.status, 400);

  const intruso = await call(`facturacion/[invoiceId]/enviar-correo`, 'POST', {
    user: B.owner,
    params: { invoiceId: facturaId },
    body: { companyId: A.companyId },
  });
  assert.equal(intruso.status, 403);
  assert.equal(enviados.length, 2);
});

test('una factura autorizada por la cola de reintentos también se envía', async () => {
  await factura().set(
    { estadoSRI: 'SIN_CONEXION', claveAcceso: CLAVE, xmlFirmado: '<x/>', correo: null },
    { merge: true }
  );
  const t0 = Date.now();
  await scheduleSriRetry(A.companyId, facturaId, { now: t0 });
  await processSriRetryQueue({
    now: t0 + 10 * 60_000,
    send: (async () => ({
      ok: true,
      estado: 'AUTORIZADO',
      mensajes: [],
      numeroAutorizacion: CLAVE,
      fechaAutorizacion: '2026-12-04T10:00:00-05:00',
      xmlAutorizado: XML_AUTORIZADO,
      rawRecepcion: '',
    })) as any,
  });
  assert.equal(enviados.length, 1);
});
