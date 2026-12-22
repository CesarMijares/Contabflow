/** Punto de venta con factura electrónica (H-26) y límite de consumidor final (H-28). */
process.env.MFA_ENFORCE = 'false';
process.env.FIRMA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { setSriSendForTests } from '@/lib/sri';
import { setEmailTransportForTests } from '@/lib/email';
import { encryptSecret } from '@/lib/secret-box';
import { FIRESTORE_CERT_MARKER, encryptCertificate } from '@/lib/sri-certificate';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';
import { makeP12 } from '../p12-helper';

let A: Tenant;
let respuesta: 'AUTORIZADO' | 'SIN_CONEXION' | 'DEVUELTA' = 'AUTORIZADO';
let xml = '';
const HOY = hoyEcuador();
const company = () => adminDb.collection('companies').doc(A.companyId);
const config = (id: string) => company().collection('config').doc(id);
const factura = async (id: string) => (await company().collection('facturas').doc(id).get()).data()!;
const stock = async () => Number((await company().collection('productos').doc(A.ids.productos[0]).get()).data()!.cantidad);
const consumidor = { id: '__consumidor_final__', nombre: 'Consumidor Final', ruc: '9999999999999' };
const crear = (extra: Record<string, unknown> = {}, precio = 20) =>
  call('facturacion/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId, canal: 'pos', cliente: consumidor, fechaEmision: HOY, condicionPago: 'contado', medioPago: 'efectivo', montoRecibido: 100,
      items: [{ productoId: A.ids.productos[0], codigo: 'P', descripcion: A.producto.nombre, cantidad: 2, precioUnitario: precio, descuento: 0, tarifaIva: 15 }],
      ...extra,
    },
  });
const emitir = (invoiceId: string) => call('facturacion/[invoiceId]/emitir', 'POST', { user: A.contador, params: { invoiceId }, body: { companyId: A.companyId } });
const guardarPos = (payload: Record<string, unknown>, user = A.owner) =>
  call('configuracion-fiscal/save', 'POST', { user, body: { companyId: A.companyId, section: 'facturacion_fisica', payload } });
const datos = async () => (await call('facturacion-fisica/data', 'GET', { user: A.contador, query: { companyId: A.companyId } })).json;

before(async () => {
  A = await seedTenant(PERFIL_A);
  const password = 'clave-prueba';
  await config('firma_certificado').set({ p12_cifrado: encryptCertificate(makeP12(password)) });
  await config('perfil_firma').set({
    ambiente: 'pruebas', certificado_pathname: FIRESTORE_CERT_MARKER, certificado_password: encryptSecret(password),
    direccion_matriz: 'Av. 1', direccion_establecimiento: 'Av. 1', codigo_establecimiento: '001', punto_emision: '001', secuencial_actual: 801,
  }, { merge: true });
  await company().collection('productos').doc(A.ids.productos[0]).set({ cantidad: 50 }, { merge: true });
  setEmailTransportForTests(async () => ({ id: 're_x' }));
  setSriSendForTests((async (a: { signedXml: string; accessKey: string }) => {
    xml = a.signedXml;
    if (respuesta !== 'AUTORIZADO') return { ok: false, estado: respuesta, mensajes: ['motivo'], rawRecepcion: '' };
    return { ok: true, estado: 'AUTORIZADO', mensajes: [], numeroAutorizacion: a.accessKey, fechaAutorizacion: '2026-12-04T10:00:00-05:00', xmlAutorizado: `<autorizacion><estado>AUTORIZADO</estado><comprobante><![CDATA[${a.signedXml}]]></comprobante></autorizacion>`, rawRecepcion: '' };
  }) as any);
});
after(() => { setSriSendForTests(null); setEmailTransportForTests(null); });

test('sin punto propio, el POS sigue la numeración de Facturas', async () => {
  assert.equal((await datos()).emision.proxima, '001-001-000000802');
  const c = await crear();
  assert.equal(c.status, 200, c.text);
  const r = await emitir(String(c.json.invoiceId));
  assert.equal(r.json.numero, '001-001-000000802', r.text);
  assert.equal((await config('perfil_firma').get()).data()!.secuencial_actual, 802);
});

test('configurar el punto 002: solo administradores, el número no baja y no se repite con Facturas', async () => {
  assert.equal((await guardarPos({ punto_emision: '002', ultimo_electronico: 209 }, A.contador)).status, 403);
  assert.equal((await guardarPos({ punto_emision: '2' })).status, 400);
  const ok = await guardarPos({ punto_emision: '002', ultimo_electronico: 209 });
  assert.equal(ok.status, 200, ok.text);
  assert.equal((await datos()).emision.proxima, '001-002-000000210');
  assert.equal((await guardarPos({ punto_emision: '002', ultimo_electronico: 100 })).status, 400);
  // Guardar otros campos del POS no exige ser administrador ni toca la numeración.
  assert.equal((await guardarPos({ punto_emision: '002', iva_porcentaje: 15 }, A.contador)).status, 200);
});

test('venta en efectivo: factura 001-002-210 autorizada, cobrada en Caja, sin tocar la serie de Facturas', async () => {
  const antes = await stock();
  const c = await crear();
  const id = String(c.json.invoiceId);
  assert.equal((await factura(id)).estadoSRI, 'No enviado');
  assert.equal((await factura(id)).journalEntryId, null, 'el borrador no contabiliza');
  const r = await emitir(id);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.numero, '001-002-000000210');
  assert.match(xml, /<ptoEmi>002<\/ptoEmi>/);
  assert.equal(r.json.claveAcceso.slice(24, 39), '001002000000210');
  const f = await factura(id);
  assert.deepEqual([f.estadoSRI, f.estadoPago, f.saldoPendiente, f.montoRecibido, f.cambio, f.clienteId], ['AUTORIZADO', 'Pagada', 0, 100, 54, '']);
  assert.equal(await stock(), antes - 2);
  const pago = (await company().collection('payments_receivable').where('facturaId', '==', id).get()).docs[0].data();
  const ls = (await company().collection('journal_lines').where('entryId', '==', pago.journalEntryId).get()).docs.map((d) => d.data());
  assert.match(String(ls.find((l) => l.debe > 0)!.accountName), /caja|efectivo/i);
  assert.equal((await config('perfil_firma').get()).data()!.secuencial_actual, 802);
  assert.equal((await datos()).emision.proxima, '001-002-000000211');
});

test('consumidor final por más de 50 se rechaza al crear y al emitir; en Facturas también', async () => {
  const r = await crear({}, 30);
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'CONSUMIDOR_FINAL');
  assert.equal((await crear({ canal: undefined, montoRecibido: undefined }, 30)).status, 400);
  const c = await crear();
  await company().collection('facturas').doc(String(c.json.invoiceId)).set({ total: 80 }, { merge: true });
  assert.equal((await emitir(String(c.json.invoiceId))).json.code, 'CONSUMIDOR_FINAL');
  assert.equal((await crear({ montoRecibido: 10 })).status, 400, 'efectivo insuficiente');
});

test('sin conexión reserva el stock y se reintenta con el mismo número; rechazada lo devuelve', async () => {
  const antes = await stock();
  respuesta = 'SIN_CONEXION';
  const id = String((await crear()).json.invoiceId);
  const p = await emitir(id);
  assert.equal(p.json.reintentoAutomatico, true, p.text);
  assert.equal(await stock(), antes - 2);
  respuesta = 'AUTORIZADO';
  assert.equal((await emitir(id)).json.numero, '001-002-000000211');
  respuesta = 'DEVUELTA';
  const malo = String((await crear()).json.invoiceId);
  const m = await emitir(malo);
  assert.equal(m.json.reintentoAutomatico, false, m.text);
  assert.equal(await stock(), antes - 2);
  assert.equal((await factura(malo)).journalEntryId, null);
  respuesta = 'AUTORIZADO';
});

test('la nota de venta queda solo para negocio popular, y Facturas no puede tomar el punto del POS', async () => {
  const nota = () => call('facturacion-fisica/create', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, cliente: consumidor, paymentMethod: 'efectivo', amountReceived: 100, fechaEmision: HOY, items: [{ productId: A.ids.productos[0], codigo: 'P', nombre: 'P', cantidad: 1, precioUnitario: 1, ivaPorcentaje: 0 }] },
  });
  assert.equal((await nota()).status, 409);
  const choque = await call('configuracion-fiscal/save', 'POST', { user: A.owner, body: { companyId: A.companyId, section: 'firma', payload: { punto_emision: '002' } } });
  assert.equal(choque.status, 400);
  assert.match(choque.json.error, /Punto de venta/);
  await config('obligaciones').set({ negocio_popular: true }, { merge: true });
  assert.equal((await datos()).emision.electronica, false);
  assert.equal((await nota()).status, 200);
});
