/**
 * Ciclo de la factura electrónica: borrador sin efecto, reserva de stock al emitir,
 * asiento y cuenta por cobrar al autorizarse, stock liberado si el SRI rechaza.
 */
process.env.MFA_ENFORCE = 'false';
process.env.FIRMA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { setSriSendForTests } from '@/lib/sri';
import { setEmailTransportForTests } from '@/lib/email';
import { encryptSecret } from '@/lib/secret-box';
import { FIRESTORE_CERT_MARKER, encryptCertificate } from '@/lib/sri-certificate';
import { postInvoiceAccounting, registerCashSaleCollection } from '@/lib/invoice-authorized';
import { processSriRetryQueue } from '@/lib/sri-retry-queue';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';
import { makeP12 } from '../p12-helper';

let A: Tenant;
let respuesta: 'AUTORIZADO' | 'SIN_CONEXION' | 'DEVUELTA' = 'AUTORIZADO';
let envios = 0;
const company = () => adminDb.collection('companies').doc(A.companyId);
const producto = () => company().collection('productos').doc(A.ids.productos[0]);
const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

before(async () => {
  A = await seedTenant(PERFIL_A);
  const password = 'clave-prueba';
  await company().collection('config').doc('firma_certificado').set({ p12_cifrado: encryptCertificate(makeP12(password)) });
  await company().collection('config').doc('perfil_firma').set(
    {
      ambiente: 'pruebas',
      certificado_pathname: FIRESTORE_CERT_MARKER,
      certificado_password: encryptSecret(password),
      direccion_matriz: 'Av. Principal 123',
      direccion_establecimiento: 'Av. Principal 123',
      codigo_establecimiento: '001',
      punto_emision: '002',
      secuencial_actual: 0,
    },
    { merge: true }
  );
  setEmailTransportForTests(async () => ({ id: 're_x' }));
  setSriSendForTests((async (args: { signedXml: string; accessKey: string }) => {
    envios += 1;
    if (respuesta === 'AUTORIZADO') {
      return {
        ok: true,
        estado: 'AUTORIZADO',
        mensajes: [],
        numeroAutorizacion: args.accessKey,
        fechaAutorizacion: '2026-12-04T10:00:00-05:00',
        xmlAutorizado: `<autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${args.accessKey}</numeroAutorizacion><comprobante><![CDATA[${args.signedXml}]]></comprobante></autorizacion>`,
        rawRecepcion: '',
      };
    }
    if (respuesta === 'DEVUELTA') return { ok: false, estado: 'DEVUELTA', mensajes: ['35 ERROR'], rawRecepcion: '' };
    return { ok: false, estado: 'SIN_CONEXION', mensajes: ['timeout'], rawRecepcion: '' };
  }) as any);
});

after(() => {
  setSriSendForTests(null);
  setEmailTransportForTests(null);
});

beforeEach(async () => {
  respuesta = 'AUTORIZADO';
  envios = 0;
  await producto().set({ cantidad: 10 }, { merge: true });
});

async function borrador(cantidad = 2, pago: Record<string, unknown> = { formaPago: 'credito' }) {
  const cliente = A.clientes[0];
  const r = await call('facturacion/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      cliente: { id: A.ids.clientes[0], nombre: cliente.nombre, ruc: cliente.ruc, email: cliente.email, direccion: 'Dir' },
      fechaEmision: hoy(),
      ...pago,
      items: [{ productoId: A.ids.productos[0], codigo: A.producto.codigo, descripcion: A.producto.nombre, cantidad, precioUnitario: 10, descuento: 0, tarifaIva: 15 }],
    },
  });
  assert.equal(r.status, 200, r.text);
  return String(r.json.invoiceId);
}
const emitir = (invoiceId: string) =>
  call('facturacion/[invoiceId]/emitir', 'POST', { user: A.contador, params: { invoiceId }, body: { companyId: A.companyId } });
const factura = async (id: string) => (await company().collection('facturas').doc(id).get()).data()!;
const stock = async () => Number((await producto().get()).data()!.cantidad);
const asientos = async (id: string) =>
  (await company().collection('journal_entries').where('reference.operationId', '==', id).get()).size;
const cobrar = (facturaId: string, amount: number) =>
  call('accounts-receivable/collect', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, facturaId, amount, date: hoy(), paymentMethod: 'transferencia' },
  });

test('el borrador no contabiliza, no mueve stock, no es deuda ni se puede cobrar', async () => {
  const id = await borrador(2);
  const f = await factura(id);
  assert.equal(f.journalEntryId, null);
  assert.equal(f.accountingStatus, 'pendiente_autorizacion');
  assert.equal(f.saldoPendiente, 0);
  assert.equal(await stock(), 10);
  assert.equal(await asientos(id), 0);
  const cartera = await call('accounts-receivable/list', 'GET', { user: A.contador, query: { companyId: A.companyId } });
  assert.equal(cartera.status, 200, cartera.text);
  assert.ok(!cartera.json.invoices.some((i: any) => i.id === id));
  const cobro = await cobrar(id, 5);
  assert.equal(cobro.status, 400);
  assert.match(cobro.json.error, /autorizada por el SRI/);
});

test('al autorizarse: stock descontado, asiento y cuenta por cobrar', async () => {
  const id = await borrador(2);
  const r = await emitir(id);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.contabilizada, true);
  const f = await factura(id);
  assert.equal(f.estadoSRI, 'AUTORIZADO');
  assert.ok(f.journalEntryId);
  assert.equal(f.saldoPendiente, 23);
  assert.equal(await stock(), 8);
  assert.equal(await asientos(id), 1);
  // Repetir la contabilización no duplica ni descuenta otra vez.
  await postInvoiceAccounting(A.companyId, id);
  assert.equal(await asientos(id), 1);
  assert.equal(await stock(), 8);
  const cobro = await cobrar(id, 5);
  assert.equal(cobro.status, 200, cobro.text);
});

test('sin stock no se envía al SRI ni se consume el secuencial', async () => {
  const id = await borrador(2);
  await producto().set({ cantidad: 1 }, { merge: true });
  const antes = Number((await company().collection('config').doc('perfil_firma').get()).data()!.secuencial_actual);
  const r = await emitir(id);
  assert.equal(r.status, 400, r.text);
  assert.match(r.json.error, /stock suficiente/);
  assert.equal(envios, 0);
  assert.equal(Number((await company().collection('config').doc('perfil_firma').get()).data()!.secuencial_actual), antes);
  assert.equal(await stock(), 1);
});

test('dos emisiones a la vez no venden el mismo stock', async () => {
  const a = await borrador(6);
  const b = await borrador(6);
  const [ra, rb] = await Promise.all([emitir(a), emitir(b)]);
  const estados = [ra.status, rb.status].sort();
  assert.equal(estados[0], 200, `${ra.text} | ${rb.text}`);
  assert.notEqual(estados[1], 200);
  assert.equal(await stock(), 4);
});

test('si el SRI rechaza, el stock vuelve y no hay asiento; luego se puede emitir de nuevo', async () => {
  const id = await borrador(3);
  respuesta = 'DEVUELTA';
  const r = await emitir(id);
  assert.equal(r.status, 422);
  assert.equal(await stock(), 10);
  assert.equal(await asientos(id), 0);
  assert.equal((await factura(id)).stockReservado, false);

  respuesta = 'AUTORIZADO';
  const otra = await emitir(id);
  assert.equal(otra.status, 200, otra.text);
  assert.equal(await stock(), 7);
  assert.equal(await asientos(id), 1);
});

test('sin respuesta: el stock queda reservado y el reintento contabiliza una sola vez', async () => {
  const id = await borrador(4);
  respuesta = 'SIN_CONEXION';
  const r = await emitir(id);
  assert.equal(r.status, 422);
  assert.equal(await stock(), 6, 'reservado mientras el SRI responde');
  assert.equal(await asientos(id), 0);

  respuesta = 'AUTORIZADO';
  const reporte = await processSriRetryQueue({ now: Date.now() + 10 * 60_000 });
  assert.equal(reporte.resultados.autorizada, 1);
  assert.equal(await stock(), 6, 'no se descuenta dos veces');
  assert.equal(await asientos(id), 1);
  assert.equal((await factura(id)).saldoPendiente, 46);
});

test('un borrador antiguo (ya contabilizado al crearse) no se contabiliza ni descuenta otra vez', async () => {
  const id = await borrador(1);
  // Así quedaban los borradores antes de este cambio.
  const entry = await company().collection('journal_entries').add({ description: 'antiguo', reference: { operationId: id } });
  await company().collection('facturas').doc(id).set({ journalEntryId: entry.id, accountingStatus: 'contabilizado', saldoPendiente: null }, { merge: true });
  const r = await emitir(id);
  assert.equal(r.status, 200, r.text);
  assert.equal(await stock(), 10);
  assert.equal(await asientos(id), 1);
});

test('el ATS no incluye borradores pero sí las autorizadas', async () => {
  const id = await borrador(1);
  const autorizada = await borrador(1);
  assert.equal((await emitir(autorizada)).status, 200);
  const mes = hoy().slice(5, 7);
  const anio = Number(hoy().slice(0, 4));
  const r = await call('tributos-sri/ats/generate', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, year: anio, month: Number(mes) },
  });
  assert.equal(r.status, 200, r.text);
  const texto = JSON.stringify(r.json);
  assert.ok(!texto.includes(`venta-${id}`), 'el borrador no aparece en el ATS');
  assert.ok(texto.includes(`venta-${autorizada}`), 'la autorizada sí aparece');
});

const pagosDe = async (id: string) =>
  (await company().collection('payments_receivable').where('facturaId', '==', id).get()).docs.map((d) => d.data());

test('contado en efectivo: al autorizarse se cobra solo, a Caja, una sola vez', async () => {
  const id = await borrador(1, { condicionPago: 'contado', medioPago: 'efectivo' });
  const r = await emitir(id);
  assert.equal(r.status, 200, r.text);
  const f = await factura(id);
  assert.equal(f.estadoPago, 'Pagada');
  assert.equal(f.saldoPendiente, 0);
  assert.equal(f.cobrosTotal, 11.5);
  const pagos = await pagosDe(id);
  assert.equal(pagos.length, 1);
  assert.equal(pagos[0].origen, 'contado');
  assert.equal(pagos[0].method, 'efectivo');
  const lineas = (await company().collection('journal_lines').where('entryId', '==', pagos[0].journalEntryId).get()).docs.map((d) => d.data());
  assert.ok(lineas.some((l) => l.debe === 11.5 && /caja|efectivo/i.test(String(l.accountName))));
  await registerCashSaleCollection(A.companyId, id);
  assert.equal((await pagosDe(id)).length, 1);
});

test('contado con transferencia va a Bancos; crédito queda por cobrar con vencimiento', async () => {
  const contado = await borrador(1, { condicionPago: 'contado', medioPago: 'transferencia' });
  await emitir(contado);
  const pago = (await pagosDe(contado))[0];
  const lineas = (await company().collection('journal_lines').where('entryId', '==', pago.journalEntryId).get()).docs.map((d) => d.data());
  assert.ok(lineas.some((l) => l.debe === 11.5 && /banco/i.test(String(l.accountName))));

  const credito = await borrador(1, { condicionPago: 'credito', medioPago: 'transferencia', plazoDias: 15 });
  await emitir(credito);
  const f = await factura(credito);
  assert.equal(f.estadoPago, 'Pendiente');
  assert.equal(f.saldoPendiente, 11.5);
  assert.equal(f.formaPago, 'Crédito 15 días · Transferencia');
  assert.equal((await pagosDe(credito)).length, 0);
});

test('plazo de crédito inválido se rechaza al crear', async () => {
  const cliente = A.clientes[0];
  const r = await call('facturacion/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      cliente: { id: A.ids.clientes[0], nombre: cliente.nombre, ruc: cliente.ruc },
      fechaEmision: hoy(),
      condicionPago: 'credito',
      plazoDias: 0,
      items: [{ codigo: 'X', descripcion: 'X', cantidad: 1, precioUnitario: 10, descuento: 0, tarifaIva: 15 }],
    },
  });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /plazo/);
});

test('dos cobros a la vez no superan el saldo', async () => {
  const id = await borrador(1);
  await emitir(id);
  const [a, b] = await Promise.all([cobrar(id, 8), cobrar(id, 8)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 400], `${a.text} | ${b.text}`);
  const f = await factura(id);
  assert.equal(f.cobrosTotal, 8);
  assert.equal(f.saldoPendiente, 3.5);
});

test('H-17: un servicio con stock 0 se factura, no mueve stock y un rechazo no le suma unidades', async () => {
  const previo = (await producto().get()).data()!;
  await producto().set({ cantidad: 0, categoria_nombre: 'Servicios' }, { merge: true });
  try {
    respuesta = 'DEVUELTA';
    const id = await borrador(1);
    await emitir(id);
    assert.equal(envios, 1, 'sí se envía al SRI');
    assert.equal(await stock(), 0, 'el rechazo no inventa existencias');

    respuesta = 'AUTORIZADO';
    const otra = await borrador(1);
    const r = await emitir(otra);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.contabilizada, true);
    assert.equal(await stock(), 0);
    assert.equal(await asientos(otra), 1);
  } finally {
    await producto().set({ categoria_nombre: previo.categoria_nombre ?? '' }, { merge: true });
  }
});
