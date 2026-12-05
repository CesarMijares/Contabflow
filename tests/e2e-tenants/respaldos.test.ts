/** Respaldos: inventario para verificar restauraciones y respaldo por empresa con los comprobantes nuevos. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { diffInventories, inventoryDatabase, totalDocuments, type DatabaseLike } from '@/lib/backup-inventory';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const db = adminDb as unknown as DatabaseLike;

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
});

test('el inventario cuenta colecciones raíz y subcolecciones de cada empresa', async () => {
  const inv = await inventoryDatabase(db);
  const facturasA = (await adminDb.collection('companies').doc(A.companyId).collection('facturas').get()).size;
  assert.ok(facturasA > 0);
  assert.equal(inv[`companies/${A.companyId}/facturas`], facturasA);
  assert.equal(inv.companies, (await adminDb.collection('companies').get()).size);
  assert.ok(inv[`companies/${B.companyId}/compras`] > 0);
  // Las sesiones de usuarios cuentan porque users entra en la lista con subcolecciones.
  assert.ok(Object.keys(inv).some((k) => /^users\/[^/]+\/sessions$/.test(k)));
  assert.ok(totalDocuments(inv) > 20);
});

test('la comparación detecta documentos faltantes y colecciones que sobran', async () => {
  const antes = await inventoryDatabase(db);
  assert.deepEqual(diffInventories(antes, antes), []);

  const ruta = `companies/${A.companyId}/clientes`;
  const uno = (await adminDb.collection(ruta).get()).docs[0];
  const copia = uno.data();
  await uno.ref.delete();
  await adminDb.collection('restauracion_extra').doc('x').set({ a: 1 });
  try {
    const despues = await inventoryDatabase(db);
    const diferencias = diffInventories(antes, despues);
    assert.deepEqual(
      diferencias.map((d) => [d.ruta, d.origen, d.copia]),
      [
        [ruta, antes[ruta], antes[ruta] - 1],
        ['restauracion_extra', 0, 1],
      ]
    );
  } finally {
    await uno.ref.set(copia);
    await adminDb.collection('restauracion_extra').doc('x').delete();
  }
});

test('el respaldo por empresa incluye retenciones, guías y liquidaciones (y nada de otra empresa)', async () => {
  const empresa = adminDb.collection('companies').doc(A.companyId);
  await empresa.collection('retenciones').doc('ret-1').set({ numero: 'RET-2026-001', total: 6.5 });
  await empresa.collection('guiasRemision').doc('gr-1').set({ numero: 'GR-2026-001' });
  await empresa.collection('liquidacionesCompra').doc('lc-1').set({ numero: 'LC-2026-001', total: 115 });
  await adminDb.collection('companies').doc(B.companyId).collection('retenciones').doc('ret-b').set({ numero: 'RET-B' });

  const r = await call('company/backups', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  const { backup } = r.json;
  assert.deepEqual(backup.collections.retenciones.map((d: any) => d.id), ['ret-1']);
  assert.equal(backup.collections.guiasRemision.length, 1);
  assert.equal(backup.collections.liquidacionesCompra[0].data.total, 115);
  assert.equal(backup.summary.retenciones, 1);
  assert.equal(backup.collections.auditoria, undefined, 'la auditoría no viaja en el archivo');
});
