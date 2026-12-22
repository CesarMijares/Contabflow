/**
 * Kardex (ítem 59) por las rutas reales: activación con saldo inicial, compra, factura autorizada con
 * su costo de ventas, factura rechazada, nota de crédito, POS, ajuste, anulación de compra y bloqueos.
 */
process.env.MFA_ENFORCE = 'false';
process.env.FIRMA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { setSriSendForTests } from '@/lib/sri';
import { setEmailTransportForTests } from '@/lib/email';
import { encryptSecret } from '@/lib/secret-box';
import { FIRESTORE_CERT_MARKER, encryptCertificate } from '@/lib/sri-certificate';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';
import { makeP12 } from '../p12-helper';

let A: Tenant;
let B: Tenant;
let respuesta: 'AUTORIZADO' | 'DEVUELTA' = 'AUTORIZADO';
const hoy = hoyEcuador();
const company = () => adminDb.collection('companies').doc(A.companyId);
const pid = () => A.ids.productos[0];
const producto = async () => (await company().collection('productos').doc(pid()).get()).data()!;
const movimientos = async () =>
  (await company().collection('kardex_movimientos').where('productoId', '==', pid()).get()).docs.map((d) => d.data()).sort((a, b) => a.orden - b.orden);
const kardex = (body: Record<string, unknown>, user = A.contador) => call('inventario/kardex', 'POST', { user, body: { companyId: A.companyId, ...body } });
const vista = (query: Record<string, string>, user = A.contador) => call('inventario/kardex', 'GET', { user, query: { companyId: A.companyId, ...query } });
async function lineas(entryId: string) {
  const snap = await company().collection('journal_lines').where('entryId', '==', entryId).get();
  return snap.docs.map((d) => d.data()).map((l) => ({ cuenta: String(l.accountName), debe: Number(l.debe), haber: Number(l.haber) }));
}

async function facturaEmitida(cantidad: number) {
  const cliente = A.clientes[0];
  const r = await call('facturacion/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      cliente: { id: A.ids.clientes[0], nombre: cliente.nombre, ruc: cliente.ruc, email: cliente.email, direccion: 'Dir' },
      fechaEmision: hoy,
      formaPago: 'credito',
      items: [{ productoId: pid(), codigo: A.producto.codigo, descripcion: A.producto.nombre, cantidad, precioUnitario: 20, descuento: 0, tarifaIva: 15 }],
    },
  });
  assert.equal(r.status, 200, r.text);
  const invoiceId = String(r.json.invoiceId);
  const e = await call('facturacion/[invoiceId]/emitir', 'POST', { user: A.contador, params: { invoiceId }, body: { companyId: A.companyId } });
  return { invoiceId, emision: e };
}

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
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
  setSriSendForTests((async (args: { signedXml: string; accessKey: string }) =>
    respuesta === 'AUTORIZADO'
      ? {
          ok: true,
          estado: 'AUTORIZADO',
          mensajes: [],
          numeroAutorizacion: args.accessKey,
          fechaAutorizacion: '2026-12-04T10:00:00-05:00',
          xmlAutorizado: `<autorizacion><estado>AUTORIZADO</estado><comprobante><![CDATA[${args.signedXml}]]></comprobante></autorizacion>`,
          rawRecepcion: '',
        }
      : { ok: false, estado: 'DEVUELTA', mensajes: ['35 ERROR'], rawRecepcion: '' }) as any);
  // Estado conocido antes de activar: 40 unidades, última compra a 7,80.
  await company().collection('productos').doc(pid()).set(
    { cantidad: 40, ultimo_precio_compra: 7.8, precio_compra_unitario: 7.8, costo_promedio: FieldValue.delete(), kardex_valor: FieldValue.delete() },
    { merge: true }
  );
});

after(() => {
  setSriSendForTests(null);
  setEmailTransportForTests(null);
});

test('sin Kardex activo: los ajustes se rechazan y nada cambia', async () => {
  const r = await kardex({ accion: 'ajuste', productoId: pid(), tipo: 'salida', motivo: 'Merma o deterioro', cantidad: 1, fecha: hoy });
  assert.equal(r.status, 409, r.text);
});

test('otra empresa no ve ni activa el Kardex', async () => {
  assert.equal((await vista({ vista: 'valuacion' }, B.owner)).status, 403);
  assert.equal((await kardex({ accion: 'activar', costos: {} }, B.owner)).status, 403);
});

test('activar: saldo inicial con el último costo y ajuste por la diferencia con la cuenta Inventario', async () => {
  const prev = await vista({ vista: 'activacion' });
  assert.equal(prev.status, 200, prev.text);
  const fila = prev.json.filas.find((f: any) => f.productoId === pid());
  assert.equal(fila.cantidad, 40);
  assert.equal(fila.costo, 7.8);

  const r = await kardex({ accion: 'activar', costos: {}, ajustarDiferencia: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.fechaCorte, hoy);
  const p = await producto();
  assert.equal(p.kardex_valor, 312);
  assert.equal(p.costo_promedio, 7.8);
  const movs = await movimientos();
  assert.equal(movs.length, 1);
  assert.equal(movs[0].tipo, 'saldo_inicial');
  assert.equal((await kardex({ accion: 'activar', costos: {} })).status, 409, 'no se activa dos veces');

  const val = await vista({ vista: 'valuacion' });
  assert.equal(val.status, 200, val.text);
  assert.equal(val.json.cuadre.cuadra, true, JSON.stringify(val.json.cuadre));
});

test('compra: entra a su costo y recalcula el promedio', async () => {
  const r = await call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: 'Proveedor', ruc: '1790011111001' },
      fecha: hoy,
      numeroDocumento: '001-002-000004567',
      formaPago: 'credito',
      items: [{ productId: pid(), nombre: A.producto.nombre, codigo: A.producto.codigo, cantidad: 100, precioCompra: 8.1, precioVenta: 12.5, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(r.status, 200, r.text);
  const p = await producto();
  assert.equal(p.cantidad, 140);
  assert.equal(p.kardex_valor, 1122);
  assert.equal(p.costo_promedio, 8.0143);
});

let facturaId = '';
test('factura autorizada: sale al promedio y genera Debe Costo de ventas / Haber Inventario', async () => {
  const { invoiceId, emision } = await facturaEmitida(25);
  assert.equal(emision.status, 200, emision.text);
  facturaId = invoiceId;
  const f = (await company().collection('facturas').doc(invoiceId).get()).data()!;
  assert.deepEqual(f.kardexCosto[pid()], { cantidad: 25, total: 200.36 });
  assert.equal(f.costoVenta, 200.36);
  const l = await lineas(f.costoVentaEntryId);
  assert.equal(l.length, 2);
  assert.deepEqual(l.find((x) => x.debe > 0), { cuenta: 'Costo de ventas', debe: 200.36, haber: 0 });
  assert.equal(l.find((x) => x.haber > 0)!.haber, 200.36);
  assert.equal((await producto()).kardex_valor, 921.64);
  // El asiento del Kardex no se revierte a mano.
  const rev = await call('accounting/reverse-entry', 'POST', { user: A.contador, body: { companyId: A.companyId, entryId: f.costoVentaEntryId, reason: 'prueba' } });
  assert.equal(rev.status, 400, rev.text);
});

test('factura rechazada por el SRI: la mercadería vuelve al mismo costo y no hay costo de ventas', async () => {
  respuesta = 'DEVUELTA';
  const antes = await producto();
  const { invoiceId } = await facturaEmitida(10);
  respuesta = 'AUTORIZADO';
  const p = await producto();
  assert.equal(p.cantidad, antes.cantidad);
  assert.equal(p.kardex_valor, antes.kardex_valor);
  const f = (await company().collection('facturas').doc(invoiceId).get()).data()!;
  assert.equal(f.costoVentaEntryId, undefined);
  const tipos = (await movimientos()).map((m) => m.tipo);
  assert.deepEqual(tipos.slice(-2), ['venta', 'venta_liberada']);
});

test('nota de crédito por devolución: entra al costo con que salió y revierte el costo de ventas', async () => {
  const c = await call('notas-credito/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      facturaId,
      motivo: 'devolucion',
      concepto: 'Devolución de 5 unidades',
      fecha: hoy,
      items: [{ productoId: pid(), codigo: A.producto.codigo, descripcion: A.producto.nombre, cantidad: 5, precioUnitario: 20, descuento: 0, tarifaIva: 15 }],
    },
  });
  assert.equal(c.status, 200, c.text);
  const notaId = String(c.json.notaId);
  const e = await call('notas-credito/[notaId]/emitir', 'POST', { user: A.contador, params: { notaId }, body: { companyId: A.companyId } });
  assert.equal(e.status, 200, e.text);
  const nota = (await company().collection('notasCredito').doc(notaId).get()).data()!;
  assert.deepEqual(nota.kardexCosto[pid()], { cantidad: 5, total: 40.07 });
  const l = await lineas(nota.costoDevolucionEntryId);
  assert.deepEqual(l.find((x) => x.haber > 0), { cuenta: 'Costo de ventas', debe: 0, haber: 40.07 });
  const p = await producto();
  assert.equal(p.cantidad, 120);
  assert.equal(p.kardex_valor, 961.71);
});

test('nota de venta POS: sale al promedio con su costo de ventas', async () => {
  // La nota de venta POS solo la usa un negocio popular (H-26).
  await company().collection('config').doc('obligaciones').set({ negocio_popular: true }, { merge: true });
  const r = await call('facturacion-fisica/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      cliente: { id: '__consumidor_final__', nombre: 'Consumidor final' },
      paymentMethod: 'efectivo',
      amountReceived: 1000,
      items: [{ productId: pid(), codigo: A.producto.codigo, nombre: A.producto.nombre, cantidad: 12, precioUnitario: 20, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(r.status, 200, r.text);
  const f = (await company().collection('facturas').doc(r.json.invoiceId).get()).data()!;
  assert.equal(f.kardexCosto[pid()].cantidad, 12);
  assert.ok(f.costoVentaEntryId, 'asiento de costo');
  assert.equal((await producto()).cantidad, 108);
  await company().collection('config').doc('obligaciones').set({ negocio_popular: false }, { merge: true });
});

test('ajuste de inventario: valida, registra el movimiento y el asiento contra merma', async () => {
  assert.equal((await kardex({ accion: 'ajuste', productoId: pid(), tipo: 'salida', motivo: 'Inventado', cantidad: 1, fecha: hoy })).status, 400);
  assert.equal((await kardex({ accion: 'ajuste', productoId: pid(), tipo: 'salida', motivo: 'Otro', cantidad: 1, fecha: hoy })).status, 400, 'Otro exige detalle');
  assert.equal((await kardex({ accion: 'ajuste', productoId: pid(), tipo: 'salida', motivo: 'Merma o deterioro', cantidad: 0, fecha: hoy })).status, 400);
  const antes = await producto();
  const r = await kardex({ accion: 'ajuste', productoId: pid(), tipo: 'salida', motivo: 'Merma o deterioro', cantidad: 3, fecha: hoy, detalle: 'sacos rotos' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.numero, 'AJ-0001');
  assert.equal(r.json.costo, antes.costo_promedio);
  const l = await lineas(r.json.journalEntryId);
  assert.equal(l.find((x) => x.debe > 0)!.cuenta, 'Pérdida por merma de inventario');
  assert.equal((await producto()).cantidad, 105);
  const aj = await vista({ vista: 'ajustes' });
  assert.equal(aj.json.ajustes[0].numero, 'AJ-0001');
});

test('anular una compra la saca al costo con que entró', async () => {
  const r = await call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: 'Proveedor', ruc: '1790011111001' },
      fecha: hoy,
      numeroDocumento: '001-002-000004601',
      formaPago: 'credito',
      items: [{ productId: pid(), nombre: A.producto.nombre, codigo: A.producto.codigo, cantidad: 10, precioCompra: 9, precioVenta: 12.5, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(r.status, 200, r.text);
  const antes = await producto();
  const v = await call('compras/[compraId]/void', 'POST', { user: A.contador, params: { compraId: r.json.compraId ?? r.json.id }, body: { companyId: A.companyId, reason: 'Error de digitación' } });
  assert.equal(v.status, 200, v.text);
  const p = await producto();
  assert.equal(p.cantidad, antes.cantidad - 10);
  assert.equal(p.kardex_valor, Math.round((antes.kardex_valor - 90) * 100) / 100);
  assert.equal((await movimientos()).at(-1)!.tipo, 'compra_anulada');
});

test('Kardex por producto: saldos encadenados y costo de ventas del periodo', async () => {
  const r = await vista({ vista: 'movimientos', productoId: pid(), desde: hoy, hasta: hoy });
  assert.equal(r.status, 200, r.text);
  const m = r.json.movimientos;
  for (let i = 1; i < m.length; i++) {
    const delta = (m[i].entrada?.total ?? 0) - (m[i].salida?.total ?? 0);
    assert.equal(Math.round((m[i - 1].saldo.valor + delta) * 100) / 100, m[i].saldo.valor, `saldo encadenado en ${m[i].documento}`);
  }
  assert.equal(m.at(-1).saldo.cantidad, (await producto()).cantidad);
  // Venta 200,36 + POS − devolución 40,07 (la factura rechazada entra y sale por lo mismo).
  const pos = m.find((x: any) => x.tipo === 'pos').salida.total;
  assert.equal(r.json.costoVentas, Math.round((200.36 + pos - 40.07) * 100) / 100);
});

test('cuadre: la cuenta Inventario coincide con el Kardex después de todo', async () => {
  const val = await vista({ vista: 'valuacion' });
  assert.equal(val.json.cuadre.cuadra, true, JSON.stringify(val.json.cuadre));
  assert.deepEqual(val.json.asientosExternos, []);
});

test('con Kardex activo: la ficha no cambia la existencia y no se borra mercadería con stock', async () => {
  const p = await producto();
  const r = await call('inventario/products/upsert', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, productId: pid(), product: { ...p, cantidad: 999, categoria_id: p.categoria_id } },
  });
  assert.ok([200, 400].includes(r.status), r.text);
  assert.equal((await producto()).cantidad, p.cantidad, 'la cantidad no cambió');
  const nuevo = await call('inventario/products/upsert', 'POST', {
    user: A.contador,
    body: { companyId: A.companyId, product: { ...p, codigo_principal: 'NUEVO-1', nombre: 'Nuevo', cantidad: 5, categoria_id: p.categoria_id } },
  });
  assert.equal(nuevo.status, 400, nuevo.text);
  const borrar = await call('inventario/products/delete', 'POST', { user: A.contador, body: { companyId: A.companyId, productId: pid() } });
  assert.equal(borrar.status, 409, borrar.text);
  const todo = await call('inventario/products/delete', 'POST', { user: A.contador, body: { companyId: A.companyId, deleteAll: true } });
  assert.equal(todo.status, 409, todo.text);
});

test('H-09: la cuenta de inventario queda fija al activar y se puede cambiar solo a otra de inventario', async () => {
  const cfg = (await company().collection('config').doc('kardex').get()).data()!;
  const antes = await vista({ vista: 'valuacion' });
  assert.equal(cfg.cuentaInventarioId, antes.json.cuenta.id, 'la activación guardó la cuenta con que comparó');

  // Una segunda cuenta de inventario sin saldo (como «Inventario de materia prima») no desplaza a la elegida.
  const otra = await call('plan-cuentas', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, codigo: '1401', nombre: 'Inventario de materia prima', tipoCuenta: 'ASSET', naturalezaCuenta: 'DEBIT', grupoEstadoFinanciero: 'CURRENT_ASSET', nivelCuenta: 1 },
  });
  assert.ok(otra.status < 300, otra.text);
  const val = await vista({ vista: 'valuacion' });
  assert.equal(val.json.cuenta.id, antes.json.cuenta.id);
  const nueva = (val.json.cuentasInventario as { id: string; code: string }[]).find((c) => c.code === '1401');
  assert.ok(nueva, 'la nueva cuenta aparece entre las elegibles');

  // No se acepta una cuenta que no es de inventario, ni el cambio desde otra empresa.
  const pasivo = (await company().collection('chart_of_accounts').where('code', '==', '2100').get()).docs[0].id;
  assert.equal((await kardex({ accion: 'cuenta-inventario', cuentaId: pasivo })).status, 400);
  assert.equal((await kardex({ accion: 'cuenta-inventario', cuentaId: nueva!.id }, B.owner)).status, 403);

  const cambio = await kardex({ accion: 'cuenta-inventario', cuentaId: nueva!.id });
  assert.equal(cambio.status, 200, cambio.text);
  assert.equal((await vista({ vista: 'valuacion' })).json.cuenta.code, '1401');
  // Se deja como estaba para no afectar a otras pruebas.
  assert.equal((await kardex({ accion: 'cuenta-inventario', cuentaId: antes.json.cuenta.id })).status, 200);
});
