/** Comprobante de retención electrónico de punta a punta (SRI y correo simulados). */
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
import { postWithholdingAccounting } from '@/lib/withholding-authorized';
import { findSalesAccounts } from '@/lib/sales-accounts';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { processSriRetryQueue } from '@/lib/sri-retry-queue';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { makeP12 } from '../p12-helper';

let A: Tenant;
let B: Tenant;
let compraId: string;
const correos: Parameters<EmailTransport>[0][] = [];
type Envio = { signedXml: string; accessKey: string; environment: string };
let envios: Envio[] = [];
let respuestaSri: 'AUTORIZADO' | 'SIN_CONEXION' | 'DEVUELTA' = 'AUTORIZADO';

const AUT_PROVEEDOR = '0212202601099001111100110010010000007771234567811';
const HOY = hoyEcuador();
const company = () => adminDb.collection('companies').doc(A.companyId);
const compra = () => company().collection('compras').doc(compraId);
const obligaciones = () => company().collection('config').doc('obligaciones');
const firma = () => company().collection('config').doc('perfil_firma');

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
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
  await obligaciones().set({ agente_retencion: true }, { merge: true });
  const previas = await company().collection('retenciones').get();
  for (const d of previas.docs) await d.ref.delete();
  await firma().set({ secuencial_ret_por_ambiente: { pruebas: 0, produccion: 0 } }, { merge: true });
  compraId = await nuevaCompra();
});

/** Compra a crédito: 10 × 10 al 15 % → subtotal 100, IVA 15, total 115. */
let secuencialCompra = 777;
async function nuevaCompra(numeroDocumento = `001-001-${String(secuencialCompra++).padStart(9, '0')}`) {
  const r = await call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: 'Aceros del Pacífico Alfa', ruc: '0990011111001' },
      fecha: HOY,
      numeroDocumento,
      formaPago: 'credito',
      items: [{ productId: A.ids.productos[0], nombre: 'Varilla', codigo: 'VAR-1', cantidad: 10, precioCompra: 10, precioVenta: 15, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(r.status, 200, r.text);
  return String(r.json.compraId);
}

const EMAIL_PROVEEDOR = 'pruebascontabflow+proveedor@iatalenthub.com';
function crear(extra: Record<string, unknown> = {}, user = A.contador) {
  return call('retenciones', 'POST', {
    user,
    body: {
      companyId: A.companyId,
      compraId,
      fecha: HOY,
      codSustento: '01',
      numeroAutorizacion: AUT_PROVEEDOR,
      proveedorEmail: EMAIL_PROVEEDOR,
      retenciones: [
        // El porcentaje y el valor que mande el navegador se ignoran.
        { impuesto: '1', codigo: '312', baseImponible: 100, porcentaje: 50, valorRetenido: 999 },
        { impuesto: '2', codigo: '1', baseImponible: 15 },
      ],
      ...extra,
    },
  });
}
const emitir = (retencionId: string, user = A.contador) =>
  call('retenciones/[retencionId]/emitir', 'POST', { user, params: { retencionId }, body: { companyId: A.companyId } });
const retencion = async (id: string) => (await company().collection('retenciones').doc(id).get()).data()!;
const pagar = (amount: number) =>
  call('accounts-payable/pay', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, compraId, date: HOY, payments: [{ method: 'transferencia', amount, reference: `TRF-${amount}` }] },
  });

test('solo agentes de retención, con autorización y códigos de la tabla vigente', async () => {
  await obligaciones().set({ agente_retencion: false, contribuyente_especial: false }, { merge: true });
  const noAgente = await crear();
  assert.equal(noAgente.status, 400);
  assert.equal(noAgente.json.code, 'RET_NO_AGENTE');
  await obligaciones().set({ agente_retencion: true }, { merge: true });

  assert.equal((await crear({ numeroAutorizacion: '123' })).status, 400);
  const codigo = await crear({ retenciones: [{ impuesto: '1', codigo: '399', baseImponible: 10 }] });
  assert.equal(codigo.status, 400);
  assert.match(codigo.json.error, /tabla vigente/);
  const base = await crear({ retenciones: [{ impuesto: '1', codigo: '312', baseImponible: 100.01 }] });
  assert.equal(base.status, 400);
  assert.match(base.json.error, /supera el subtotal/);
  const ivaDeMas = await crear({ retenciones: [{ impuesto: '2', codigo: '2', baseImponible: 16 }] });
  assert.equal(ivaDeMas.status, 400);

  compraId = await nuevaCompra('FAC-777');
  const sinNumero = await crear();
  assert.equal(sinNumero.status, 400);
  assert.match(sinNumero.json.error, /001-001-000000123/);
});

test('el servidor pone porcentajes del catálogo y recalcula los valores', async () => {
  const r = await crear();
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.aviso, null);
  const ret = await retencion(r.json.retencionId);
  assert.deepEqual(
    ret.lineas.map((l: any) => [l.impuesto, l.codigo, l.porcentaje, l.valorRetenido]),
    [['1', '312', 2, 2], ['2', '1', 30, 4.5]]
  );
  assert.equal(ret.total, 6.5);
  assert.equal(ret.estado, 'Borrador');
  assert.equal(ret.docSustento.numero, String((await compra().get()).data()!.numeroDocumento).replace(/-/g, ''));
  assert.match(ret.numero, /^RET-\d{4}-\d{3}$/);
  // La autorización del proveedor queda en la compra para el ATS y la próxima vez.
  assert.equal((await compra().get()).data()!.autorizacionProveedor, AUT_PROVEEDOR);
});

test('emitir: XML 2.0.0 válido, asiento, saldo de la compra, correo y pagos', async () => {
  const creada = await crear();
  const r = await emitir(creada.json.retencionId);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.numero, '001-001-000000001');
  assert.equal(r.json.contabilizada, true);
  assert.equal(r.json.correo?.status, 'sent');

  const enviado = envios[0];
  assert.equal(enviado.accessKey.slice(8, 10), '07');
  const dir = path.join(__dirname, '..', 'fixtures', 'sri-xsd');
  const v = await validateXML({
    xml: [{ fileName: 'ret.xml', contents: enviado.signedXml }],
    schema: [{ fileName: 'ComprobanteRetencion_V2.0.0.xsd', contents: fs.readFileSync(path.join(dir, 'ComprobanteRetencion_V2.0.0.xsd'), 'utf8') }],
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
  assert.match(enviado.signedXml, new RegExp(`<numAutDocSustento>${AUT_PROVEEDOR}</numAutDocSustento>`));

  // Secuencial propio, separado de facturas y notas.
  const f = (await firma().get()).data()!;
  assert.equal(f.secuencial_ret_por_ambiente.pruebas, 1);
  assert.equal(f.secuencial_actual, 5);

  // Asiento: Debe CxP 6.50; Haber retenciones de renta 2.00 e IVA 4.50.
  const ret = await retencion(creada.json.retencionId);
  assert.equal(ret.estado, 'Emitida');
  const lineas = (await company().collection('journal_lines').where('entryId', '==', ret.journalEntryId).get()).docs.map((d) => d.data());
  assert.equal(lineas.reduce((s, l) => s + l.debe, 0), 6.5);
  assert.ok(lineas.some((l) => l.haber === 2 && /renta/i.test(l.accountName)));
  assert.ok(lineas.some((l) => l.haber === 4.5 && /IVA/.test(l.accountName)));

  // La compra baja su saldo y guarda los valores para el ATS.
  let c = (await compra().get()).data()!;
  assert.equal(c.retencionesTotal, 6.5);
  assert.equal(c.saldoPendiente, 108.5);
  assert.equal(c.retIrValor, 2);
  assert.equal(c.retIvaValor, 4.5);

  // Correo al proveedor.
  assert.equal(correos.length, 1);
  assert.equal(correos[0].to, EMAIL_PROVEEDOR);
  assert.match(correos[0].subject, /Comprobante de retención 001-001-000000001/);
  assert.match(correos[0].attachments![0].filename, /RIDE-retencion/);

  // Idempotente.
  await postWithholdingAccounting(A.companyId, creada.json.retencionId);
  const asientos = await company().collection('journal_entries').where('reference.operationId', '==', creada.json.retencionId).get();
  assert.equal(asientos.size, 1);
  assert.equal((await compra().get()).data()!.retencionesTotal, 6.5);

  // Una sola retención por compra.
  const otra = await crear();
  assert.equal(otra.status, 409);

  // Pagar: no se puede pagar el total; sí el neto. La conciliación no devuelve la retención.
  assert.equal((await pagar(115)).status, 400);
  const neto = await pagar(108.5);
  assert.equal(neto.status, 200, neto.text);
  c = (await compra().get()).data()!;
  assert.equal(c.saldoPendiente, 0);
  assert.equal(c.estado, 'Pagada');
  const conciliar = await call('accounts-payable/reconcile', 'POST', { user: A.owner, body: { companyId: A.companyId } });
  assert.equal(conciliar.status, 200, conciliar.text);
  assert.equal((await compra().get()).data()!.saldoPendiente, 0);

  // No se anula una compra con retención autorizada.
  const anular = await call('compras/[compraId]/void', 'POST', {
    user: A.owner,
    params: { compraId },
    body: { companyId: A.companyId, reason: 'prueba' },
  });
  assert.equal(anular.status, 400);
  assert.match(anular.json.error, /retención/);
});

test('las cuentas de retención no se confunden con el IVA en ventas', async () => {
  const creada = await crear();
  await emitir(creada.json.retencionId);
  const { iva } = await findSalesAccounts(A.companyId);
  assert.equal(iva?.name, 'IVA en ventas por pagar');
});

test('no retiene más que el saldo por pagar', async () => {
  assert.equal((await pagar(112)).status, 200);
  const r = await crear();
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'RET_SALDO');
});

test('sin respuesta del SRI: entra a la cola y se autoriza en el reintento', async () => {
  const creada = await crear();
  respuestaSri = 'SIN_CONEXION';
  const r = await emitir(creada.json.retencionId);
  assert.equal(r.status, 422);
  assert.equal(r.json.reintentoAutomatico, true);
  const cola = await adminDb.collection('sri_retry_queue').doc(`${A.companyId}__retenciones__${creada.json.retencionId}`).get();
  assert.equal(cola.data()?.collection, 'retenciones');
  // Mientras está en proceso, la compra queda reservada.
  assert.equal((await compra().get()).data()!.retencionEnCursoId, creada.json.retencionId);

  respuestaSri = 'AUTORIZADO';
  const report = await processSriRetryQueue({ now: Date.now() + 10 * 60_000 });
  assert.equal(report.resultados.autorizada, 1);
  assert.equal(envios[1].signedXml, envios[0].signedXml, 'mismo XML y misma clave');
  const ret = await retencion(creada.json.retencionId);
  assert.equal(ret.estadoSRI, 'AUTORIZADO');
  assert.equal((await compra().get()).data()!.retencionesTotal, 6.5);
});

test('devuelta: libera la compra, se borra y se puede emitir una corregida', async () => {
  const mala = await crear();
  respuestaSri = 'DEVUELTA';
  assert.equal((await emitir(mala.json.retencionId)).status, 422);
  assert.equal((await compra().get()).data()!.retencionEnCursoId, undefined);
  const borrar = await call('retenciones/[retencionId]/delete', 'POST', {
    user: A.contador,
    params: { retencionId: mala.json.retencionId },
    body: { companyId: A.companyId },
  });
  assert.equal(borrar.status, 200, borrar.text);

  respuestaSri = 'AUTORIZADO';
  const buena = await crear();
  const r = await emitir(buena.json.retencionId);
  assert.equal(r.status, 200, r.text);
  const borrarAutorizada = await call('retenciones/[retencionId]/delete', 'POST', {
    user: A.contador,
    params: { retencionId: buena.json.retencionId },
    body: { companyId: A.companyId },
  });
  assert.equal(borrarAutorizada.status, 409);
});

test('otra empresa no puede crear, emitir ni descargar', async () => {
  assert.equal((await crear({}, B.owner)).status, 403);
  const creada = await crear();
  assert.equal((await emitir(creada.json.retencionId, B.owner)).status, 403);
  await emitir(creada.json.retencionId);
  for (const tipo of ['ride', 'xml']) {
    const ajena = await call(`retenciones/[retencionId]/${tipo}`, 'GET', {
      user: B.owner,
      params: { retencionId: creada.json.retencionId },
      query: { companyId: A.companyId },
    });
    assert.equal(ajena.status, 403);
    const propia = await call(`retenciones/[retencionId]/${tipo}`, 'GET', {
      user: A.contador,
      params: { retencionId: creada.json.retencionId },
      query: { companyId: A.companyId },
    });
    assert.equal(propia.status, 200, `${tipo}: ${propia.text}`);
  }
});

test('el ATS usa los valores retenidos exactos', async () => {
  const creada = await crear();
  await emitir(creada.json.retencionId);
  const [anio, mes] = HOY.split('-').map(Number);
  const r = await call('tributos-sri/ats/generate', 'POST', { user: A.owner, body: { companyId: A.companyId, year: anio, month: mes } });
  assert.equal(r.status, 200, r.text);
  const fila = r.json.rows.find((x: any) => x.id === `compra-${compraId}`);
  assert.equal(fila.retIrValor, 2);
  assert.equal(fila.retIvaValor, 4.5);
});

test('el cliente no puede escribir el secuencial de retenciones', async () => {
  const r = await call('configuracion-fiscal/save', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, section: 'firma', payload: { secuencial_ret_por_ambiente: { pruebas: 999 }, punto_emision: '001' } },
  });
  assert.equal(r.status, 200, r.text);
  assert.notEqual((await firma().get()).data()!.secuencial_ret_por_ambiente?.pruebas, 999);
});
