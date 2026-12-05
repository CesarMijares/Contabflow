/** Nota de crédito electrónica de punta a punta (SRI y correo simulados). */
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
import { postCreditNoteAccounting } from '@/lib/credit-note-authorized';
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
      cobrosTotal: 0,
      saldoPendiente: facturaTotal,
      notasCredito: [],
    },
    { merge: true }
  );
  if (f.clienteId) {
    await company().collection('clientes').doc(String(f.clienteId)).set({ email: 'pruebascontabflow+cliente@iatalenthub.com' }, { merge: true });
  }
  const previas = await company().collection('notasCredito').get();
  for (const d of previas.docs) await d.ref.delete();
  await firma().set({ secuencial_nc_por_ambiente: { pruebas: 0, produccion: 0 } }, { merge: true });
});

/** Una línea que acredita `valorConIva` (precio sin IVA al 15 %). */
function crear(valorConIva: number, extra: Record<string, unknown> = {}, user = A.contador) {
  return call('notas-credito/create', 'POST', {
    user,
    body: {
      companyId: A.companyId,
      facturaId,
      motivo: 'devolucion',
      concepto: 'Devolución de 1 unidad',
      fecha: '2026-12-04',
      // Totales enviados por el navegador: el servidor los ignora y recalcula.
      total: 0.01,
      subtotal: 999,
      items: [{ codigo: 'P-1', descripcion: 'Taladro', cantidad: 1, precioUnitario: +(valorConIva / 1.15).toFixed(2), descuento: 0, tarifaIva: 15 }],
      ...extra,
    },
  });
}
const emitir = (notaId: string, user = A.contador) =>
  call('notas-credito/[notaId]/emitir', 'POST', { user, params: { notaId }, body: { companyId: A.companyId } });

test('solo sobre facturas AUTORIZADAS y nunca por más de lo facturado', async () => {
  await factura().set({ estadoSRI: 'No enviado' }, { merge: true });
  const borrador = await crear(10);
  assert.equal(borrador.status, 400);
  assert.match(borrador.json.error, /AUTORIZADA/);

  await factura().set({ estadoSRI: 'AUTORIZADO' }, { merge: true });
  const demasiado = await crear(facturaTotal + 50);
  assert.equal(demasiado.status, 400);
  assert.match(demasiado.json.error, /supera/);

  const tarifaMala = await crear(10, {
    items: [{ codigo: 'X', descripcion: 'X', cantidad: 1, precioUnitario: 10, tarifaIva: 7 }],
  });
  assert.equal(tarifaMala.status, 400);
});

test('el servidor recalcula los totales y queda en borrador ligada a la factura', async () => {
  const r = await crear(23);
  assert.equal(r.status, 200, r.text);
  const nota = (await company().collection('notasCredito').doc(r.json.notaId).get()).data()!;
  assert.equal(nota.estado, 'borrador');
  assert.equal(nota.estadoSRI, 'No enviado');
  assert.equal(nota.total, 23);
  assert.equal(nota.subtotal, 20);
  assert.equal(nota.ivaTotal, 3);
  assert.deepEqual(nota.docModificado.numero, '001-001-000000005');
  assert.equal(nota.motivoSri, 'Devolución: Devolución de 1 unidad');
});

test('emitir: XML válido, secuencial propio, asiento, saldo de la factura y correo', async () => {
  const creada = await crear(23);
  const r = await emitir(creada.json.notaId);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.numero, '001-001-000000001');
  assert.equal(r.json.contabilizada, true);
  assert.equal(r.json.correo?.status, 'sent');

  // XML firmado: código 04, factura modificada y esquema oficial.
  const enviado = envios[0];
  assert.equal(enviado.accessKey.slice(8, 10), '04');
  assert.equal(enviado.environment, 'pruebas');
  assert.match(enviado.signedXml, /<numDocModificado>001-001-000000005<\/numDocModificado>/);
  const dir = path.join(__dirname, '..', 'fixtures', 'sri-xsd');
  const v = await validateXML({
    xml: [{ fileName: 'nc.xml', contents: enviado.signedXml }],
    schema: [{ fileName: 'NotaCredito_V1.1.0.xsd', contents: fs.readFileSync(path.join(dir, 'NotaCredito_V1.1.0.xsd'), 'utf8') }],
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

  // Secuencial de notas de crédito separado del de facturas.
  const f = (await firma().get()).data()!;
  assert.equal(f.secuencial_nc_por_ambiente.pruebas, 1);
  assert.equal(f.secuencial_actual, 5);

  // Asiento: Debe ventas 20 + IVA 3, Haber cuentas por cobrar 23.
  const nota = (await company().collection('notasCredito').doc(creada.json.notaId).get()).data()!;
  assert.equal(nota.estado, 'emitida');
  const lineas = (await company().collection('journal_lines').where('entryId', '==', nota.journalEntryId).get()).docs.map((d) => d.data());
  assert.equal(lineas.reduce((s, l) => s + l.debe, 0), 23);
  assert.equal(lineas.reduce((s, l) => s + l.haber, 0), 23);
  assert.ok(lineas.some((l) => l.debe === 3));

  // La factura baja su saldo.
  const fac = (await factura().get()).data()!;
  assert.equal(fac.notasCreditoTotal, 23);
  assert.equal(Math.round(fac.saldoPendiente * 100), Math.round((facturaTotal - 23) * 100));

  // Correo con RIDE y XML de la nota.
  assert.equal(correos.length, 1);
  assert.match(correos[0].subject, /Nota de crédito 001-001-000000001/);
  assert.match(correos[0].attachments![0].filename, /RIDE-nota-credito/);

  // Contabilizar otra vez no duplica el asiento.
  await postCreditNoteAccounting(A.companyId, creada.json.notaId);
  const asientos = await company().collection('journal_entries').where('reference.operationId', '==', creada.json.notaId).get();
  assert.equal(asientos.size, 1);
  assert.equal((await factura().get()).data()!.notasCreditoTotal, 23);

  // Ya no queda saldo para otra nota que exceda lo disponible.
  const otra = await crear(facturaTotal - 23 + 1);
  assert.equal(otra.status, 400);
});

test('sin respuesta del SRI: entra a la cola y se autoriza en el reintento', async () => {
  const creada = await crear(11.5);
  respuestaSri = 'SIN_CONEXION';
  const r = await emitir(creada.json.notaId);
  assert.equal(r.status, 422);
  assert.equal(r.json.reintentoAutomatico, true);
  const cola = await adminDb.collection('sri_retry_queue').doc(`${A.companyId}__notasCredito__${creada.json.notaId}`).get();
  assert.equal(cola.data()?.collection, 'notasCredito');

  respuestaSri = 'AUTORIZADO';
  const report = await processSriRetryQueue({ now: Date.now() + 10 * 60_000 });
  assert.equal(report.resultados.autorizada, 1);
  assert.equal(envios.length, 2);
  assert.equal(envios[1].signedXml, envios[0].signedXml, 'mismo XML y misma clave');
  const nota = (await company().collection('notasCredito').doc(creada.json.notaId).get()).data()!;
  assert.equal(nota.estadoSRI, 'AUTORIZADO');
  assert.ok(nota.journalEntryId);
  assert.equal((await factura().get()).data()!.notasCreditoTotal, 11.5);
});

test('autorizada no se borra; devuelta sí, y no cuenta contra el límite', async () => {
  const creada = await crear(5.75);
  await emitir(creada.json.notaId);
  const borrar = await call('notas-credito/[notaId]/delete', 'POST', {
    user: A.contador,
    params: { notaId: creada.json.notaId },
    body: { companyId: A.companyId },
  });
  assert.equal(borrar.status, 409);

  const mala = await crear(5.75);
  respuestaSri = 'DEVUELTA';
  const r = await emitir(mala.json.notaId);
  assert.equal(r.status, 422);
  const borrarMala = await call('notas-credito/[notaId]/delete', 'POST', {
    user: A.contador,
    params: { notaId: mala.json.notaId },
    body: { companyId: A.companyId },
  });
  assert.equal(borrarMala.status, 200, borrarMala.text);
});

test('otra empresa no puede emitir ni descargar la nota', async () => {
  const creada = await crear(5.75);
  const r = await emitir(creada.json.notaId, B.owner);
  assert.equal(r.status, 403);
  const ride = await call('notas-credito/[notaId]/ride', 'GET', {
    user: B.owner,
    params: { notaId: creada.json.notaId },
    query: { companyId: A.companyId },
  });
  assert.equal(ride.status, 403);
  assert.equal(envios.length, 0);
});

test('el RIDE de la nota autorizada se descarga como PDF', async () => {
  const creada = await crear(5.75);
  await emitir(creada.json.notaId);
  const ride = await call('notas-credito/[notaId]/ride', 'GET', {
    user: A.contador,
    params: { notaId: creada.json.notaId },
    query: { companyId: A.companyId },
  });
  assert.equal(ride.status, 200);
});

test('el formulario 104 declara solo las notas de crédito autorizadas', async () => {
  const autorizada = await crear(23);
  await emitir(autorizada.json.notaId);
  await crear(11.5); // queda en borrador
  const r = await call('tributos-sri/form104/generate', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, year: 2026, month: 12 },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.summary.notasCreditoEmitidas, 20);
});

test('devolución: el stock vuelve al autorizarse, una sola vez y sin exceder lo vendido', async () => {
  const f = (await factura().get()).data()!;
  const item = f.items[0];
  const productoRef = company().collection('productos').doc(String(item.productoId));
  const stockAntes = Number((await productoRef.get()).data()!.cantidad);
  const linea = (cantidad: number) => ({
    items: [{ productoId: item.productoId, codigo: item.codigo, descripcion: item.descripcion, cantidad, precioUnitario: item.precioUnitario, descuento: 0, tarifaIva: 15 }],
  });

  const excede = await crear(0, linea(Number(item.cantidad) + 1));
  assert.equal(excede.status, 400);
  assert.match(excede.json.error, /No puedes devolver/);

  const creada = await crear(0, linea(2));
  assert.equal(creada.status, 200, creada.text);
  // En borrador todavía no regresa nada.
  assert.equal(Number((await productoRef.get()).data()!.cantidad), stockAntes);

  const r = await emitir(creada.json.notaId);
  assert.equal(r.status, 200, r.text);
  assert.equal(Number((await productoRef.get()).data()!.cantidad), stockAntes + 2);
  const nota = (await company().collection('notasCredito').doc(creada.json.notaId).get()).data()!;
  assert.equal(nota.inventarioDevuelto, true);

  // Repetir la contabilización no vuelve a sumar.
  await postCreditNoteAccounting(A.companyId, creada.json.notaId);
  assert.equal(Number((await productoRef.get()).data()!.cantidad), stockAntes + 2);

  // Lo ya devuelto cuenta para la siguiente devolución.
  const resto = await crear(0, linea(Number(item.cantidad) - 1));
  assert.equal(resto.status, 400);
  assert.match(resto.json.error, new RegExp(`quedan ${Number(item.cantidad) - 2}`));
});

test('un descuento con productos de la factura no toca el inventario', async () => {
  const f = (await factura().get()).data()!;
  const item = f.items[0];
  const productoRef = company().collection('productos').doc(String(item.productoId));
  const stockAntes = Number((await productoRef.get()).data()!.cantidad);
  const creada = await crear(0, {
    motivo: 'descuento',
    concepto: 'Descuento por pronto pago',
    items: [{ productoId: item.productoId, codigo: item.codigo, descripcion: item.descripcion, cantidad: 1, precioUnitario: 1, descuento: 0, tarifaIva: 15 }],
  });
  assert.equal(creada.status, 200, creada.text);
  await emitir(creada.json.notaId);
  assert.equal(Number((await productoRef.get()).data()!.cantidad), stockAntes);
});
