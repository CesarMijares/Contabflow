/**
 * Numeración interna sin duplicados: el número del borrador de factura y de la nota
 * de crédito se reserva en la misma transacción que crea el documento.
 */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, type Tenant } from './seed';

let A: Tenant;
before(async () => {
  A = await seedTenant(PERFIL_A);
});

const company = () => adminDb.collection('companies').doc(A.companyId);
const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

function facturaBody(cantidad = 1) {
  const cliente = A.clientes[0];
  return {
    companyId: A.companyId,
    cliente: { id: A.ids.clientes[0], nombre: cliente.nombre, ruc: cliente.ruc, email: cliente.email, direccion: 'Dirección' },
    fechaEmision: hoy(),
    formaPago: 'credito',
    observaciones: 'Prueba de numeración',
    items: [
      {
        productoId: A.ids.productos[0],
        codigo: A.producto.codigo,
        descripcion: A.producto.nombre,
        cantidad,
        precioUnitario: A.producto.precio,
        descuento: 0,
        tarifaIva: 15,
      },
    ],
  };
}

const sufijo = (numero: string) => Number(numero.split('-').pop());

test('cinco facturas creadas a la vez reciben números distintos y seguidos', async () => {
  await company().collection('productos').doc(A.ids.productos[0]).set({ cantidad: 1000 }, { merge: true });
  const respuestas = await Promise.all(
    Array.from({ length: 5 }, () => call('facturacion/create', 'POST', { user: A.contador, body: facturaBody() }))
  );
  respuestas.forEach((r) => assert.equal(r.status, 200, r.text));
  const numeros = respuestas.map((r) => r.json.numero as string);
  assert.equal(new Set(numeros).size, 5, `números repetidos: ${numeros.join(', ')}`);
  const ordenados = numeros.map(sufijo).sort((a, b) => a - b);
  for (let i = 1; i < ordenados.length; i++) assert.equal(ordenados[i], ordenados[i - 1] + 1);
});

test('empresa antigua sin contador: sigue después del mayor número existente', async () => {
  await company().collection('counters').doc('facturas').delete();
  const antigua = (await company().collection('facturas').limit(1).get()).docs[0];
  await antigua.ref.set({ numero: 'FAC-20250101-0090' }, { merge: true });
  const r = await call('facturacion/create', 'POST', { user: A.contador, body: facturaBody() });
  assert.equal(r.status, 200, r.text);
  assert.equal(sufijo(r.json.numero), 91);
});

test('stock insuficiente detectado dentro de la transacción responde 400, no 500', async () => {
  // Simula que otra venta descontó el stock justo después de la validación previa:
  // el pedido pasa el primer control pero la transacción lo rechaza.
  const ref = company().collection('productos').doc(A.ids.productos[0]);
  await ref.set({ cantidad: 3 }, { merge: true });
  const original = adminDb.runTransaction.bind(adminDb);
  (adminDb as any).runTransaction = async (fn: any) => {
    (adminDb as any).runTransaction = original;
    await ref.set({ cantidad: 1 }, { merge: true });
    return original(fn);
  };
  try {
    const r = await call('facturacion/create', 'POST', { user: A.contador, body: facturaBody(2) });
    assert.equal(r.status, 400, r.text);
    assert.match(r.json.error, /stock suficiente/);
  } finally {
    (adminDb as any).runTransaction = original;
  }
});

test('dos facturas a la vez no pueden vender el mismo stock', async () => {
  await company().collection('productos').doc(A.ids.productos[0]).set({ cantidad: 3 }, { merge: true });
  const [a, b] = await Promise.all([
    call('facturacion/create', 'POST', { user: A.contador, body: facturaBody(2) }),
    call('facturacion/create', 'POST', { user: A.contador, body: facturaBody(2) }),
  ]);
  const estados = [a.status, b.status].sort();
  assert.deepEqual(estados, [200, 400], `${a.text} | ${b.text}`);
  const stock = (await company().collection('productos').doc(A.ids.productos[0]).get()).data()?.cantidad;
  assert.equal(stock, 1);
});

test('tres notas de crédito a la vez reciben números distintos', async () => {
  // La nota de crédito siempre modifica una factura AUTORIZADA.
  const facturaId = A.ids.facturas[2];
  await company().collection('facturas').doc(facturaId).set(
    { estadoSRI: 'AUTORIZADO', numero: '001-001-000000009', claveAcceso: '0112202601179001234500110010010000000091234567810', total: 1000 },
    { merge: true }
  );
  const body = {
    companyId: A.companyId,
    facturaId,
    motivo: 'devolucion',
    concepto: 'Prueba de numeración',
    items: [{ codigo: 'I', descripcion: 'Ítem', cantidad: 1, precioUnitario: 10, descuento: 0, tarifaIva: 15 }],
  };
  const respuestas = await Promise.all(
    Array.from({ length: 3 }, () => call('notas-credito/create', 'POST', { user: A.contador, body }))
  );
  respuestas.forEach((r) => assert.equal(r.status, 200, r.text));
  const numeros = respuestas.map((r) => r.json.numero as string);
  assert.equal(new Set(numeros).size, 3, `números repetidos: ${numeros.join(', ')}`);
});
