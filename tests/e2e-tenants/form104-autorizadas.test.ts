/** Formulario 104: solo se declaran facturas autorizadas por el SRI y las de POS. */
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
const generar = async () => {
  const r = await call('tributos-sri/form104/generate', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, year: 2025, month: 3 },
  });
  assert.equal(r.status, 200, r.text);
  return r.json.summary;
};

test('borrador, pendiente o rechazada no se declaran; autorizada y POS sí', async () => {
  const marzo = company().collection('facturas').doc(A.ids.facturas[2]);
  const subtotal = Number((await marzo.get()).data()!.subtotal);

  for (const estado of ['No enviado', 'Pendiente', 'DEVUELTA']) {
    await marzo.set({ estadoSRI: estado }, { merge: true });
    const s = await generar();
    assert.equal(s.facturasCount, 0, estado);
    assert.equal(s.ventas15, 0, estado);
    assert.equal(s.facturasNoAutorizadas, 1, estado);
    assert.equal(s.ventasNoAutorizadas, subtotal, estado);
  }

  await marzo.set({ estadoSRI: 'AUTORIZADO' }, { merge: true });
  const autorizada = await generar();
  assert.equal(autorizada.facturasCount, 1);
  assert.equal(autorizada.ventas15, subtotal);
  assert.equal(autorizada.facturasNoAutorizadas, 0);

  await company().collection('facturas').add({
    numero: 'POS-000001',
    tipo: 'POS',
    origen: 'pos',
    estado: 'Emitida',
    estadoSRI: 'No aplica',
    fechaEmision: '2025-03-20',
    subtotal: 100,
    ivaTotal: 15,
    total: 115,
    items: [{ cantidad: 1, precioUnitario: 100, descuento: 0, tarifaIva: 15, base: 100, iva: 15, total: 115 }],
  });
  const conPos = await generar();
  assert.equal(conPos.facturasCount, 2);
  assert.equal(conPos.ventas15, subtotal + 100);
});
