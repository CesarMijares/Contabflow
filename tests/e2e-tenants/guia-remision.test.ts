/** Guía de remisión electrónica de punta a punta (SRI y correo simulados). */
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
let facturaId: string;
let facturaTotal: number;
const correos: Parameters<EmailTransport>[0][] = [];
type Envio = { signedXml: string; accessKey: string; environment: string };
let envios: Envio[] = [];
let respuestaSri: 'AUTORIZADO' | 'SIN_CONEXION' | 'DEVUELTA' = 'AUTORIZADO';

const HOY = hoyEcuador();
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
  const previas = await company().collection('guiasRemision').get();
  for (const d of previas.docs) await d.ref.delete();
  await firma().set({ secuencial_gr_por_ambiente: { pruebas: 0, produccion: 0 } }, { merge: true });
});



const TRANSPORTISTA = { razonSocial: 'Transportes Andes', identificacion: '1712345678', placa: 'pbc-1234' };
async function lineaFactura() {
  const f = (await factura().get()).data()!;
  return f.items[0] as { productoId: string; codigo: string; descripcion: string; cantidad: number };
}
async function crear(extra: Record<string, unknown> = {}, user = A.contador) {
  const it = await lineaFactura();
  return call('guias-remision', 'POST', {
    user,
    body: {
      companyId: A.companyId,
      facturaId,
      fechaIniTransporte: HOY,
      fechaFinTransporte: HOY,
      dirPartida: 'Bodega central, Ambato',
      transportista: TRANSPORTISTA,
      motivo: 'venta',
      ruta: 'Ambato - Quito',
      items: [{ productoId: it.productoId, codigo: it.codigo, descripcion: it.descripcion, cantidad: 1 }],
      ...extra,
    },
  });
}
const emitir = (guiaId: string, user = A.contador) =>
  call('guias-remision/[guiaId]/emitir', 'POST', { user, params: { guiaId }, body: { companyId: A.companyId } });
const guia = async (id: string) => (await company().collection('guiasRemision').doc(id).get()).data()!;
const ddmmyyyy = (iso: string) => iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);

test('valida factura autorizada, transportista, fechas y cantidades', async () => {
  await factura().set({ estadoSRI: 'No enviado' }, { merge: true });
  const noAutorizada = await crear();
  assert.equal(noAutorizada.status, 400);
  assert.match(noAutorizada.json.error, /AUTORIZADA/);
  await factura().set({ estadoSRI: 'AUTORIZADO' }, { merge: true });

  assert.equal((await crear({ transportista: { ...TRANSPORTISTA, placa: '' } })).status, 400);
  assert.equal((await crear({ transportista: { ...TRANSPORTISTA, identificacion: '123' } })).status, 400);
  const fechas = await crear({ fechaFinTransporte: '2020-01-01' });
  assert.equal(fechas.status, 400);
  assert.match(fechas.json.error, /anterior/);
  const ajeno = await crear({ items: [{ descripcion: 'Producto que no se vendió', cantidad: 1 }] });
  assert.equal(ajeno.status, 400);
  assert.match(ajeno.json.error, /no está en la factura/);
  const it = await lineaFactura();
  const demasiado = await crear({ items: [{ productoId: it.productoId, descripcion: it.descripcion, cantidad: it.cantidad + 1 }] });
  assert.equal(demasiado.status, 400);
  assert.equal(demasiado.json.code, 'GR_CANTIDAD');
});

test('con factura: toma destinatario y sustento de la factura y recuerda el transportista', async () => {
  const r = await crear();
  assert.equal(r.status, 200, r.text);
  const g = await guia(r.json.guiaId);
  const f = (await factura().get()).data()!;
  assert.equal(g.estado, 'Borrador');
  assert.match(g.numero, /^GR-\d{4}-\d{3}$/);
  assert.equal(g.destinatario.identificacion, f.clienteIdentificacion);
  assert.equal(g.destinatario.razonSocial, f.clienteNombre);
  assert.equal(g.destinatario.motivoTraslado, 'Venta');
  assert.deepEqual(g.docSustento, { numero: '001-001-000000005', numeroAutorizacion: CLAVE_FACTURA, fechaEmision: String(f.fechaEmision).slice(0, 10) });
  assert.equal(g.transportista.placa, 'PBC-1234');
  assert.equal(g.destinatarioEmail, 'pruebascontabflow+cliente@iatalenthub.com');

  const lista = await call('guias-remision', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(lista.status, 200, lista.text);
  assert.equal(lista.json.predeterminados.transportista.razonSocial, 'Transportes Andes');
  assert.equal(lista.json.predeterminados.dirPartida, 'Bodega central, Ambato');
});

test('emitir: XML válido, clave con la fecha de inicio, correo; sin asiento ni inventario', async () => {
  const it = await lineaFactura();
  const producto = company().collection('productos').doc(it.productoId);
  const stockAntes = Number((await producto.get()).data()!.cantidad);
  const asientosAntes = (await company().collection('journal_entries').get()).size;

  const creada = await crear();
  const r = await emitir(creada.json.guiaId);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.numero, '001-001-000000001');
  assert.equal(r.json.correo?.status, 'sent');

  const enviado = envios[0];
  assert.equal(enviado.accessKey.slice(8, 10), '06');
  assert.equal(enviado.accessKey.slice(0, 8), ddmmyyyy(HOY));
  const dir = path.join(__dirname, '..', 'fixtures', 'sri-xsd');
  const v = await validateXML({
    xml: [{ fileName: 'gr.xml', contents: enviado.signedXml }],
    schema: [{ fileName: 'GuiaRemision_V1.1.0.xsd', contents: fs.readFileSync(path.join(dir, 'GuiaRemision_V1.1.0.xsd'), 'utf8') }],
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
  assert.match(enviado.signedXml, /<numDocSustento>001-001-000000005<\/numDocSustento>/);

  const f = (await firma().get()).data()!;
  assert.equal(f.secuencial_gr_por_ambiente.pruebas, 1);
  assert.equal(f.secuencial_actual, 5);
  assert.equal((await guia(creada.json.guiaId)).estado, 'Emitida');

  // La guía no toca inventario ni contabilidad.
  assert.equal(Number((await producto.get()).data()!.cantidad), stockAntes);
  assert.equal((await company().collection('journal_entries').get()).size, asientosAntes);

  assert.equal(correos.length, 1);
  assert.match(correos[0].subject, /Guía de remisión 001-001-000000001/);
  assert.match(correos[0].attachments![0].filename, /RIDE-guia-remision/);

  // Lo trasladado cuenta para la siguiente guía de la misma factura.
  const lista = await call('guias-remision', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  const fac = lista.json.facturas.find((x: any) => x.id === facturaId);
  const linea = fac.items.find((x: any) => x.productoId === it.productoId);
  assert.equal(linea.pendiente, it.cantidad - 1);
  const resto = await crear({ items: [{ productoId: it.productoId, descripcion: it.descripcion, cantidad: it.cantidad }] });
  assert.equal(resto.status, 400);
  assert.match(resto.json.error, new RegExp(`quedan ${it.cantidad - 1}`));

  assert.equal((await emitir(creada.json.guiaId)).status, 409);
});

test('no se emite antes de que empiece el transporte', async () => {
  const manana = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const creada = await crear({ fechaIniTransporte: manana, fechaFinTransporte: manana });
  assert.equal(creada.status, 200, creada.text);
  const r = await emitir(creada.json.guiaId);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /inicio del transporte/);
  assert.equal(envios.length, 0);
});

test('sin factura: traslado entre establecimientos', async () => {
  const sinDestino = await crear({ facturaId: '', items: [{ descripcion: 'Sillas', cantidad: 4 }] });
  assert.equal(sinDestino.status, 400);
  const r = await crear({
    facturaId: '',
    motivo: 'traslado_establecimientos',
    codEstabDestino: '002',
    destinatario: { identificacion: '1790011111001', razonSocial: 'Sucursal Quito', direccion: 'Av. Amazonas, Quito' },
    items: [{ codigo: 'SIL-1', descripcion: 'Sillas', cantidad: 4 }],
  });
  assert.equal(r.status, 200, r.text);
  const e = await emitir(r.json.guiaId);
  assert.equal(e.status, 200, e.text);
  assert.ok(!envios[0].signedXml.includes('codDocSustento'));
  assert.match(envios[0].signedXml, /<codEstabDestino>002<\/codEstabDestino>/);
});

test('sin respuesta del SRI: cola de reintentos con el mismo XML', async () => {
  const creada = await crear();
  respuestaSri = 'SIN_CONEXION';
  const r = await emitir(creada.json.guiaId);
  assert.equal(r.status, 422);
  assert.equal(r.json.reintentoAutomatico, true);
  const cola = await adminDb.collection('sri_retry_queue').doc(`${A.companyId}__guiasRemision__${creada.json.guiaId}`).get();
  assert.equal(cola.data()?.collection, 'guiasRemision');
  respuestaSri = 'AUTORIZADO';
  const report = await processSriRetryQueue({ now: Date.now() + 10 * 60_000 });
  assert.equal(report.resultados.autorizada, 1);
  assert.equal(envios[1].signedXml, envios[0].signedXml);
  assert.equal((await guia(creada.json.guiaId)).estadoSRI, 'AUTORIZADO');
  assert.equal(correos.length, 1, 'el reintento también envía el correo');
});

test('devuelta no cuenta para las cantidades y se puede borrar; autorizada no', async () => {
  const it = await lineaFactura();
  const mala = await crear({ items: [{ productoId: it.productoId, descripcion: it.descripcion, cantidad: it.cantidad }] });
  respuestaSri = 'DEVUELTA';
  assert.equal((await emitir(mala.json.guiaId)).status, 422);
  respuestaSri = 'AUTORIZADO';
  const otra = await crear({ items: [{ productoId: it.productoId, descripcion: it.descripcion, cantidad: it.cantidad }] });
  assert.equal(otra.status, 200, otra.text);
  const borrar = await call('guias-remision/[guiaId]/delete', 'POST', { user: A.contador, params: { guiaId: mala.json.guiaId }, body: { companyId: A.companyId } });
  assert.equal(borrar.status, 200, borrar.text);
  await emitir(otra.json.guiaId);
  const borrarAutorizada = await call('guias-remision/[guiaId]/delete', 'POST', { user: A.contador, params: { guiaId: otra.json.guiaId }, body: { companyId: A.companyId } });
  assert.equal(borrarAutorizada.status, 409);
});

test('otra empresa no puede crear, emitir ni descargar', async () => {
  assert.equal((await crear({}, B.owner)).status, 403);
  const creada = await crear();
  assert.equal((await emitir(creada.json.guiaId, B.owner)).status, 403);
  await emitir(creada.json.guiaId);
  for (const tipo of ['ride', 'xml']) {
    const ajena = await call(`guias-remision/[guiaId]/${tipo}`, 'GET', { user: B.owner, params: { guiaId: creada.json.guiaId }, query: { companyId: A.companyId } });
    assert.equal(ajena.status, 403);
    const propia = await call(`guias-remision/[guiaId]/${tipo}`, 'GET', { user: A.contador, params: { guiaId: creada.json.guiaId }, query: { companyId: A.companyId } });
    assert.equal(propia.status, 200, `${tipo}: ${propia.text}`);
  }
});

test('el cliente no puede escribir el secuencial de guías', async () => {
  const r = await call('configuracion-fiscal/save', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, section: 'firma', payload: { secuencial_gr_por_ambiente: { pruebas: 999 }, punto_emision: '001' } },
  });
  assert.equal(r.status, 200, r.text);
  assert.notEqual((await firma().get()).data()!.secuencial_gr_por_ambiente?.pruebas, 999);
});

test('O-21: el acompañante se guarda, sale en el XML y en la lista, y no se copia a la guía siguiente', async () => {
  const creada = await crear({ acompanante: { nombre: 'Luis Pérez', identificacion: '1809924036' } });
  assert.equal((await emitir(creada.json.guiaId)).status, 200);
  assert.match(envios[0].signedXml, /Luis P[ée]rez - 1809924036/);
  const lista = await call('guias-remision', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(lista.json.guias.find((g: any) => g.id === creada.json.guiaId).acompanante, 'Luis Pérez');
  assert.equal(lista.json.predeterminados.transportista.acompanante, undefined);
  assert.equal((await crear({ acompanante: { nombre: 'Luis' } })).status, 400);
});

test('H-20: con nombre comercial guardado en Configuración fiscal, el XML lleva la razón social', async () => {
  const antes = (await company().get()).data()!;
  const guardado = await call('configuracion-fiscal/save', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      section: 'firma',
      payload: { ruc: A.ruc, razon_social: 'Rosa Villacrés', nombre_comercial: 'Ferretería El Constructor', direccion_matriz: 'Av. Bolivariana km 3, Ambato', tipo_firma: 'archivo' },
    },
  });
  assert.equal(guardado.status, 200, JSON.stringify(guardado.json));
  assert.equal((await company().get()).data()!.name, 'Ferretería El Constructor');
  const creada = await crear();
  assert.equal((await emitir(creada.json.guiaId)).status, 200);
  assert.match(envios[0].signedXml, /<razonSocial>Rosa Villacr[eé]s<\/razonSocial>/);
  assert.match(envios[0].signedXml, /<nombreComercial>Ferreter[ií]a El Constructor<\/nombreComercial>/);
  await company().set({ name: antes.name, legalName: antes.legalName }, { merge: true });
});
