/** Liquidación de compra electrónica de punta a punta (SRI y correo simulados). */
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
  for (const col of ['liquidacionesCompra', 'retenciones']) {
    const previas = await company().collection(col).get();
    for (const d of previas.docs) await d.ref.delete();
  }
  await firma().set({ secuencial_lc_por_ambiente: { pruebas: 0, produccion: 0 }, secuencial_ret_por_ambiente: { pruebas: 0, produccion: 0 } }, { merge: true });
  compraId = await nuevaCompra();
});

/** Compra a crédito: 10 × 10 al 15 % → subtotal 100, IVA 15, total 115. */
async function nuevaCompra(numeroDocumento = '', items?: Record<string, unknown>[]) {
  const r = await call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: 'Aceros del Pacífico Alfa', ruc: '0990011111001' },
      fecha: HOY,
      numeroDocumento,
      formaPago: 'credito',
      items: items ?? [{ productId: A.ids.productos[0], nombre: 'Varilla', codigo: 'VAR-1', cantidad: 10, precioCompra: 10, precioVenta: 15, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(r.status, 200, r.text);
  return String(r.json.compraId);
}


const EMAIL_PROVEEDOR = 'pruebascontabflow+proveedor@iatalenthub.com';
const crear = (extra: Record<string, unknown> = {}, user = A.contador) =>
  call('liquidaciones-compra', 'POST', {
    user,
    body: { companyId: A.companyId, compraId, fecha: HOY, proveedorIdentificacion: '1712345678', proveedorEmail: EMAIL_PROVEEDOR, ...extra },
  });
const emitir = (liquidacionId: string, user = A.contador) =>
  call('liquidaciones-compra/[liquidacionId]/emitir', 'POST', { user, params: { liquidacionId }, body: { companyId: A.companyId } });
const liquidacion = async (id: string) => (await company().collection('liquidacionesCompra').doc(id).get()).data()!;
const dir = path.join(__dirname, '..', 'fixtures', 'sri-xsd');
const validar = (xml: string, xsd: string) =>
  validateXML({
    xml: [{ fileName: 'doc.xml', contents: xml }],
    schema: [{ fileName: xsd, contents: fs.readFileSync(path.join(dir, xsd), 'utf8') }],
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

test('solo compras sin comprobante del proveedor; vendedor con identificación válida', async () => {
  await compra().set({ autorizacionProveedor: AUT_PROVEEDOR }, { merge: true });
  const conFactura = await crear();
  assert.equal(conFactura.status, 400);
  assert.equal(conFactura.json.code, 'LC_TIENE_FACTURA');
  const lista = await call('liquidaciones-compra', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.ok(!lista.json.compras.some((c: any) => c.id === compraId), 'no se ofrece una compra con factura');
  await compra().set({ autorizacionProveedor: null }, { merge: true });

  assert.equal((await crear({ proveedorIdentificacion: '12345' })).status, 400);
  assert.equal((await crear({ fecha: '2020-01-01' })).status, 400);
});

test('el borrador sale de la compra: productos, IVA, total y forma de pago', async () => {
  const r = await crear();
  assert.equal(r.status, 200, r.text);
  const l = await liquidacion(r.json.liquidacionId);
  assert.match(l.numero, /^LC-\d{4}-\d{3}$/);
  assert.equal(l.estado, 'Borrador');
  assert.equal(l.total, 115);
  assert.equal(l.ivaTotal, 15);
  assert.equal(l.items[0].precioUnitario, 10);
  assert.equal(l.formaPagoSri, '20');
  assert.equal(l.proveedorIdentificacion, '1712345678');
});

test('si el redondeo del SRI no cuadra con la compra, no se liquida', async () => {
  const centavos = [1, 2, 3].map((i) => ({
    productId: A.ids.productos[0], nombre: `Insumo ${i}`, codigo: `INS-${i}`, cantidad: 1, precioCompra: 0.03, precioVenta: 1, ivaPorcentaje: 15,
  }));
  compraId = await nuevaCompra('', centavos);
  const r = await crear();
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'LC_DIFERENCIA');
});

test('emitir: XML válido; la compra toma número, autorización y tipo 03; correo al vendedor; sin asiento', async () => {
  const asientosAntes = (await company().collection('journal_entries').get()).size;
  const creada = await crear();
  const r = await emitir(creada.json.liquidacionId);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.numero, '001-001-000000001');
  assert.equal(r.json.compraVinculada, true);
  assert.equal(r.json.correo?.status, 'sent');

  const enviado = envios[0];
  assert.equal(enviado.accessKey.slice(8, 10), '03');
  const v = await validar(enviado.signedXml, 'LiquidacionCompra_V1.1.0.xsd');
  assert.equal(v.valid, true, JSON.stringify(v.errors));
  assert.match(enviado.signedXml, /<identificacionProveedor>1712345678<\/identificacionProveedor>/);

  const f = (await firma().get()).data()!;
  assert.equal(f.secuencial_lc_por_ambiente.pruebas, 1);

  const c = (await compra().get()).data()!;
  assert.equal(c.numeroDocumento, '001-001-000000001');
  assert.equal(c.tipoComprobante, '03 - Liquidacion de compra');
  assert.equal(c.autorizacionProveedor, enviado.accessKey);
  assert.equal(c.liquidacionId, creada.json.liquidacionId);
  assert.equal(c.liquidacionEnCursoId, undefined);
  assert.equal((await company().collection('journal_entries').get()).size, asientosAntes);

  assert.equal(correos.length, 1);
  assert.equal(correos[0].to, EMAIL_PROVEEDOR);
  assert.match(correos[0].subject, /Liquidación de compra 001-001-000000001/);
  assert.match(correos[0].attachments![0].filename, /RIDE-liquidacion-compra/);

  assert.equal((await crear()).status, 409, 'ya tiene liquidación');
  assert.equal((await emitir(creada.json.liquidacionId)).status, 409);

  const anular = await call('compras/[compraId]/void', 'POST', { user: A.owner, params: { compraId }, body: { companyId: A.companyId, reason: 'prueba' } });
  assert.equal(anular.status, 400);
  assert.match(anular.json.error, /liquidación/);
});

test('la retención sobre una compra liquidada usa el documento sustento 03', async () => {
  const creada = await crear();
  await emitir(creada.json.liquidacionId);
  const c = (await compra().get()).data()!;
  const ret = await call('retenciones', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      compraId,
      fecha: HOY,
      numeroAutorizacion: c.autorizacionProveedor,
      retenciones: [{ impuesto: '1', codigo: '312', baseImponible: 100 }],
    },
  });
  assert.equal(ret.status, 200, ret.text);
  const e = await call('retenciones/[retencionId]/emitir', 'POST', { user: A.contador, params: { retencionId: ret.json.retencionId }, body: { companyId: A.companyId } });
  assert.equal(e.status, 200, e.text);
  const xmlRet = envios[1].signedXml;
  assert.match(xmlRet, /<codDocSustento>03<\/codDocSustento>/);
  assert.match(xmlRet, /<numDocSustento>001001000000001<\/numDocSustento>/);
  const v = await validar(xmlRet, 'ComprobanteRetencion_V2.0.0.xsd');
  assert.equal(v.valid, true, JSON.stringify(v.errors));

  const [anio, mes] = HOY.split('-').map(Number);
  const ats = await call('tributos-sri/ats/generate', 'POST', { user: A.owner, body: { companyId: A.companyId, year: anio, month: mes } });
  const fila = ats.json.rows.find((x: any) => x.id === `compra-${compraId}`);
  assert.match(fila.comprobante, /^03/);
});

test('sin respuesta del SRI: cola de reintentos y la compra queda reservada', async () => {
  const creada = await crear();
  respuestaSri = 'SIN_CONEXION';
  const r = await emitir(creada.json.liquidacionId);
  assert.equal(r.status, 422);
  assert.equal(r.json.reintentoAutomatico, true);
  assert.equal((await compra().get()).data()!.liquidacionEnCursoId, creada.json.liquidacionId);
  const otra = await crear();
  assert.equal(otra.status, 409);
  const cola = await adminDb.collection('sri_retry_queue').doc(`${A.companyId}__liquidacionesCompra__${creada.json.liquidacionId}`).get();
  assert.equal(cola.data()?.collection, 'liquidacionesCompra');
  respuestaSri = 'AUTORIZADO';
  const report = await processSriRetryQueue({ now: Date.now() + 10 * 60_000 });
  assert.equal(report.resultados.autorizada, 1);
  assert.equal(envios[1].signedXml, envios[0].signedXml);
  assert.equal((await compra().get()).data()!.liquidacionId, creada.json.liquidacionId);
});

test('devuelta: libera la compra, se borra y se emite una corregida', async () => {
  const mala = await crear();
  respuestaSri = 'DEVUELTA';
  assert.equal((await emitir(mala.json.liquidacionId)).status, 422);
  assert.equal((await compra().get()).data()!.liquidacionEnCursoId, undefined);
  const borrar = await call('liquidaciones-compra/[liquidacionId]/delete', 'POST', { user: A.contador, params: { liquidacionId: mala.json.liquidacionId }, body: { companyId: A.companyId } });
  assert.equal(borrar.status, 200, borrar.text);
  respuestaSri = 'AUTORIZADO';
  const buena = await crear();
  assert.equal((await emitir(buena.json.liquidacionId)).status, 200);
  const borrarAutorizada = await call('liquidaciones-compra/[liquidacionId]/delete', 'POST', { user: A.contador, params: { liquidacionId: buena.json.liquidacionId }, body: { companyId: A.companyId } });
  assert.equal(borrarAutorizada.status, 409);
});

test('otra empresa no puede crear, emitir ni descargar', async () => {
  assert.equal((await crear({}, B.owner)).status, 403);
  const creada = await crear();
  assert.equal((await emitir(creada.json.liquidacionId, B.owner)).status, 403);
  await emitir(creada.json.liquidacionId);
  for (const tipo of ['ride', 'xml']) {
    const ajena = await call(`liquidaciones-compra/[liquidacionId]/${tipo}`, 'GET', { user: B.owner, params: { liquidacionId: creada.json.liquidacionId }, query: { companyId: A.companyId } });
    assert.equal(ajena.status, 403);
    const propia = await call(`liquidaciones-compra/[liquidacionId]/${tipo}`, 'GET', { user: A.contador, params: { liquidacionId: creada.json.liquidacionId }, query: { companyId: A.companyId } });
    assert.equal(propia.status, 200, `${tipo}: ${propia.text}`);
  }
});

test('el cliente no puede escribir el secuencial de liquidaciones', async () => {
  const r = await call('configuracion-fiscal/save', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, section: 'firma', payload: { secuencial_lc_por_ambiente: { pruebas: 999 }, punto_emision: '001' } },
  });
  assert.equal(r.status, 200, r.text);
  assert.notEqual((await firma().get()).data()!.secuencial_lc_por_ambiente?.pruebas, 999);
});
