/** Nota de débito electrónica de punta a punta (SRI y correo simulados). */
process.env.MFA_ENFORCE = 'false';
process.env.FIRMA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateXML } from 'xmllint-wasm';
import { adminDb } from '@/lib/firebase-admin';
import { setSriSendForTests } from '@/lib/sri';
import { setEmailTransportForTests, type EmailTransport } from '@/lib/email';
import { encryptSecret } from '@/lib/secret-box';
import { FIRESTORE_CERT_MARKER, encryptCertificate } from '@/lib/sri-certificate';
import { postDebitNoteAccounting } from '@/lib/debit-note-authorized';
import { processSriRetryQueue } from '@/lib/sri-retry-queue';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { makeP12 } from '../p12-helper';

let A: Tenant;
let B: Tenant;
let facturaId: string;
let facturaTotal: number;
const correos: Parameters<EmailTransport>[0][] = [];
type Envio = { signedXml: string; accessKey: string; environment: string };
let envios: Envio[] = [];
let respuestaSri: 'AUTORIZADO' | 'SIN_CONEXION' | 'DEVUELTA' = 'AUTORIZADO';

const CLAVE_FACTURA = '0112202601179001234500110010010000000051234567810';
const company = () => adminDb.collection('companies').doc(A.companyId);
const factura = () => company().collection('facturas').doc(facturaId);
const firma = () => company().collection('config').doc('perfil_firma');

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  facturaId = A.ids.facturas[0];
  const password = 'clave-prueba';
  await company().collection('config').doc('firma_certificado').set({ p12_cifrado: encryptCertificate(makeP12(password)) });
  await firma().set({
    ambiente: 'pruebas',
    certificado_pathname: FIRESTORE_CERT_MARKER,
    certificado_password: encryptSecret(password),
    direccion_matriz: 'Av. Principal 123',
    direccion_establecimiento: 'Av. Principal 123',
    codigo_establecimiento: '001',
    punto_emision: '001',
    secuencial_actual: 5,
  });
  process.env.EMAIL_FROM = 'ContabFlow <facturas@iatalenthub.com>';
  process.env.VERCEL_ENV = 'preview';
  setEmailTransportForTests(async (m) => {
    correos.push(m);
    return { id: `re_${correos.length}` };
  });
  setSriSendForTests(async (args: Envio) => {
    envios.push(args);
    if (respuestaSri === 'AUTORIZADO') {
      return {
        ok: true,
        estado: 'AUTORIZADO',
        mensajes: [],
        numeroAutorizacion: args.accessKey,
        fechaAutorizacion: '2026-12-04T10:00:00-05:00',
        xmlAutorizado: `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${args.accessKey}</numeroAutorizacion><fechaAutorizacion>2026-12-04T10:00:00-05:00</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[${args.signedXml}]]></comprobante></autorizacion>`,
        rawRecepcion: '',
      } as any;
    }
    if (respuestaSri === 'DEVUELTA') {
      return { ok: false, estado: 'DEVUELTA', mensajes: ['35 ARCHIVO NO CUMPLE ESTRUCTURA'], rawRecepcion: '' } as any;
    }
    return { ok: false, estado: 'SIN_CONEXION', mensajes: ['timeout'], rawRecepcion: '' } as any;
  });
});

after(() => {
  setSriSendForTests(null);
  setEmailTransportForTests(null);
  delete process.env.VERCEL_ENV;
});

beforeEach(async () => {
  envios = [];
  correos.length = 0;
  respuestaSri = 'AUTORIZADO';
  const f = (await factura().get()).data()!;
  facturaTotal = Number(f.total);
  await factura().set(
    {
      estadoSRI: 'AUTORIZADO',
      numero: '001-001-000000005',
      claveAcceso: CLAVE_FACTURA,
      clienteEmail: 'pruebascontabflow+cliente@iatalenthub.com',
      notasCreditoTotal: 0,
      notasDebitoTotal: 0,
      cobrosTotal: 0,
      saldoPendiente: facturaTotal,
      notasCredito: [],
    },
    { merge: true }
  );
  if (f.clienteId) {
    await company().collection('clientes').doc(String(f.clienteId)).set({ email: 'pruebascontabflow+cliente@iatalenthub.com' }, { merge: true });
  }
  for (const col of ['notasDebito', 'notasCredito']) {
    const previas = await company().collection(col).get();
    for (const d of previas.docs) await d.ref.delete();
  }
  await firma().set({ secuencial_nd_por_ambiente: { pruebas: 0, produccion: 0 }, secuencial_nc_por_ambiente: { pruebas: 0, produccion: 0 } }, { merge: true });
});


/** Un cargo de `base` sin IVA (al 15 %). */
function crear(base: number, extra: Record<string, unknown> = {}, user = A.contador) {
  return call('notas-debito', 'POST', {
    user,
    body: {
      companyId: A.companyId,
      facturaId,
      fecha: '2026-12-04',
      tarifaIva: 15,
      // El navegador no decide el total: el servidor lo recalcula.
      total: 0.01,
      motivos: [{ reasonCode: 'intereses', razon: '15 días de mora', valor: base }],
      ...extra,
    },
  });
}
const emitir = (notaId: string, user = A.contador) =>
  call('notas-debito/[notaId]/emitir', 'POST', { user, params: { notaId }, body: { companyId: A.companyId } });
const nota = async (id: string) => (await company().collection('notasDebito').doc(id).get()).data()!;

test('solo sobre facturas AUTORIZADAS y con motivos válidos', async () => {
  await factura().set({ estadoSRI: 'No enviado' }, { merge: true });
  const borrador = await crear(10);
  assert.equal(borrador.status, 400);
  assert.match(borrador.json.error, /AUTORIZADA/);
  await factura().set({ estadoSRI: 'AUTORIZADO' }, { merge: true });

  const sinFactura = await crear(10, { facturaId: '' });
  assert.equal(sinFactura.status, 400);
  const sinValor = await crear(0);
  assert.equal(sinValor.status, 400);
  const sinRazon = await crear(10, { motivos: [{ razon: '', valor: 10 }] });
  assert.equal(sinRazon.status, 400);
  const tarifaMala = await crear(10, { tarifaIva: 7 });
  assert.equal(tarifaMala.status, 400);
  const fechaAnterior = await crear(10, { fecha: '2020-01-01' });
  assert.equal(fechaAnterior.status, 400);
});

test('el servidor recalcula y toma cliente y forma de pago de la factura', async () => {
  const r = await crear(20, {
    motivos: [
      { reasonCode: 'intereses', razon: '15 días de mora', valor: 12.5 },
      { reasonCode: 'costos_gastos', razon: 'Envío urgente', valor: 7.5 },
    ],
  });
  assert.equal(r.status, 200, r.text);
  const n = await nota(r.json.notaId);
  const f = (await factura().get()).data()!;
  assert.equal(n.estado, 'Borrador');
  assert.equal(n.estadoSRI, 'No enviado');
  assert.equal(n.subtotal, 20);
  assert.equal(n.ivaTotal, 3);
  assert.equal(n.total, 23);
  assert.equal(n.motivos.length, 2);
  assert.equal(n.motivos[0].razon, 'Intereses por mora: 15 días de mora');
  assert.equal(n.clienteIdentificacion, f.clienteIdentificacion);
  assert.equal(n.docModificado.numero, '001-001-000000005');
  assert.match(n.numero, /^ND-2026-\d{3}$/);
  assert.ok(n.pago?.formaPago, 'lleva la forma de pago SRI de la factura');
  // Campos del formato anterior para reportes.
  assert.equal(n.base, 20);
  assert.equal(n.relatedDocument, '001-001-000000005');
});

test('emitir: XML válido, secuencial propio, asiento, saldo de la factura y correo', async () => {
  const creada = await crear(20);
  const r = await emitir(creada.json.notaId);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.numero, '001-001-000000001');
  assert.equal(r.json.contabilizada, true);
  assert.equal(r.json.correo?.status, 'sent');

  const enviado = envios[0];
  assert.equal(enviado.accessKey.slice(8, 10), '05');
  assert.equal(enviado.environment, 'pruebas');
  assert.match(enviado.signedXml, /<numDocModificado>001-001-000000005<\/numDocModificado>/);
  const dir = path.join(__dirname, '..', 'fixtures', 'sri-xsd');
  const v = await validateXML({
    xml: [{ fileName: 'nd.xml', contents: enviado.signedXml }],
    schema: [{ fileName: 'NotaDebito_V1.0.0.xsd', contents: fs.readFileSync(path.join(dir, 'NotaDebito_V1.0.0.xsd'), 'utf8') }],
    preload: [
      {
        fileName: 'xmldsig-core-schema.xsd',
        contents: fs
          .readFileSync(path.join(dir, 'xmldsig-core-schema.xsd'), 'utf8')
          .replace(/<!DOCTYPE[\s\S]*?\]>/, '')
          .replace(/<!DOCTYPE[^>]*>/, ''),
      },
    ],
  });
  assert.equal(v.valid, true, JSON.stringify(v.errors));

  // Secuencial de notas de débito separado de facturas y notas de crédito.
  const f = (await firma().get()).data()!;
  assert.equal(f.secuencial_nd_por_ambiente.pruebas, 1);
  assert.equal(f.secuencial_nc_por_ambiente.pruebas, 0);
  assert.equal(f.secuencial_actual, 5);

  // Asiento: Debe cuentas por cobrar 23; Haber ingresos 20 + IVA 3.
  const n = await nota(creada.json.notaId);
  assert.equal(n.estado, 'Emitida');
  const lineas = (await company().collection('journal_lines').where('entryId', '==', n.journalEntryId).get()).docs.map((d) => d.data());
  assert.equal(lineas.reduce((s, l) => s + l.debe, 0), 23);
  assert.equal(lineas.reduce((s, l) => s + l.haber, 0), 23);
  assert.ok(lineas.some((l) => l.haber === 3));

  // La factura sube su saldo por cobrar.
  const fac = (await factura().get()).data()!;
  assert.equal(fac.notasDebitoTotal, 23);
  assert.equal(Math.round(fac.saldoPendiente * 100), Math.round((facturaTotal + 23) * 100));

  // Correo con RIDE y XML de la nota.
  assert.equal(correos.length, 1);
  assert.match(correos[0].subject, /Nota de débito 001-001-000000001/);
  assert.match(correos[0].attachments![0].filename, /RIDE-nota-debito/);

  // Contabilizar otra vez no duplica nada.
  await postDebitNoteAccounting(A.companyId, creada.json.notaId);
  const asientos = await company().collection('journal_entries').where('reference.operationId', '==', creada.json.notaId).get();
  assert.equal(asientos.size, 1);
  assert.equal((await factura().get()).data()!.notasDebitoTotal, 23);

  // Una vez autorizada no se vuelve a emitir.
  const otra = await emitir(creada.json.notaId);
  assert.equal(otra.status, 409);
});

test('sin respuesta del SRI: entra a la cola y se autoriza en el reintento', async () => {
  const creada = await crear(10);
  respuestaSri = 'SIN_CONEXION';
  const r = await emitir(creada.json.notaId);
  assert.equal(r.status, 422);
  assert.equal(r.json.reintentoAutomatico, true);
  const cola = await adminDb.collection('sri_retry_queue').doc(`${A.companyId}__notasDebito__${creada.json.notaId}`).get();
  assert.equal(cola.data()?.collection, 'notasDebito');

  respuestaSri = 'AUTORIZADO';
  const report = await processSriRetryQueue({ now: Date.now() + 10 * 60_000 });
  assert.equal(report.resultados.autorizada, 1);
  assert.equal(envios.length, 2);
  assert.equal(envios[1].signedXml, envios[0].signedXml, 'mismo XML y misma clave');
  const n = await nota(creada.json.notaId);
  assert.equal(n.estadoSRI, 'AUTORIZADO');
  assert.ok(n.journalEntryId);
  assert.equal((await factura().get()).data()!.notasDebitoTotal, 11.5);
});

test('autorizada no se borra; devuelta sí', async () => {
  const creada = await crear(5);
  await emitir(creada.json.notaId);
  const borrar = await call('notas-debito/[notaId]/delete', 'POST', {
    user: A.contador,
    params: { notaId: creada.json.notaId },
    body: { companyId: A.companyId },
  });
  assert.equal(borrar.status, 409);

  const mala = await crear(5);
  respuestaSri = 'DEVUELTA';
  const r = await emitir(mala.json.notaId);
  assert.equal(r.status, 422);
  const borrarMala = await call('notas-debito/[notaId]/delete', 'POST', {
    user: A.contador,
    params: { notaId: mala.json.notaId },
    body: { companyId: A.companyId },
  });
  assert.equal(borrarMala.status, 200, borrarMala.text);
});

test('otra empresa no puede crear, emitir ni descargar', async () => {
  const ajena = await crear(5, {}, B.owner);
  assert.equal(ajena.status, 403);
  const creada = await crear(5);
  const r = await emitir(creada.json.notaId, B.owner);
  assert.equal(r.status, 403);
  const ride = await call('notas-debito/[notaId]/ride', 'GET', {
    user: B.owner,
    params: { notaId: creada.json.notaId },
    query: { companyId: A.companyId },
  });
  assert.equal(ride.status, 403);
  assert.equal(envios.length, 0);
});

test('RIDE y XML de la nota autorizada se descargan', async () => {
  const creada = await crear(5);
  await emitir(creada.json.notaId);
  for (const tipo of ['ride', 'xml']) {
    const res = await call(`notas-debito/[notaId]/${tipo}`, 'GET', {
      user: A.contador,
      params: { notaId: creada.json.notaId },
      query: { companyId: A.companyId },
    });
    assert.equal(res.status, 200, `${tipo}: ${res.text}`);
  }
});

test('el formulario 104 declara solo las notas de débito autorizadas', async () => {
  const autorizada = await crear(20);
  await emitir(autorizada.json.notaId);
  await crear(10); // queda en borrador
  const r = await call('tributos-sri/form104/generate', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, year: 2026, month: 12 },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.summary.notasDebitoEmitidas, 20);
});

test('el cliente no puede escribir el secuencial de notas de débito', async () => {
  const r = await call('configuracion-fiscal/save', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, section: 'firma', payload: { secuencial_nd_por_ambiente: { pruebas: 999 }, punto_emision: '001' } },
  });
  assert.equal(r.status, 200, r.text);
  const f = (await firma().get()).data()!;
  assert.notEqual(f.secuencial_nd_por_ambiente?.pruebas, 999, r.text);
});
