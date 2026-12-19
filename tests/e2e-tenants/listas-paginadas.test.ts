/** Ítem 48: listas por período en páginas de 50, sin repetir ni saltar registros. */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const company = () => adminDb.collection('companies').doc(A.companyId);

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  // 120 asientos en marzo de 2030 (fechas repetidas a propósito) y 3 fuera del período.
  for (let i = 0; i < 120; i += 1) {
    const day = String(1 + (i % 28)).padStart(2, '0');
    await company().collection('journal_entries').doc(`pag-${String(i).padStart(3, '0')}`).set({ date: `2030-03-${day}`, status: 'POSTED', description: `Asiento ${i}`, totals: { debe: 1, haber: 1 } });
  }
  for (const d of ['2030-02-28', '2030-04-01', '2031-01-01']) {
    await company().collection('journal_entries').doc(`fuera-${d}`).set({ date: d, status: 'POSTED', description: 'fuera', totals: { debe: 1, haber: 1 } });
  }
  for (let i = 0; i < 60; i += 1) {
    await company().collection('auditoria').add({ action: 'LEER', module: 'prueba', description: `r${i}`, createdAt: Timestamp.fromDate(new Date(`2030-05-${String(1 + (i % 28)).padStart(2, '0')}T15:00:00Z`)) });
  }
});

const entries = (query: Record<string, string>) => call('accounting/entries', 'GET', { user: A.owner, query: { companyId: A.companyId, ...query } });

test('Libro diario: 120 asientos del período en páginas de 50, 50 y 20, sin repetir ni saltar', async () => {
  const vistos: string[] = [];
  let cursor = '';
  const tamanos: number[] = [];
  for (let i = 0; i < 5; i += 1) {
    const r = await entries({ from: '2030-03-01', to: '2030-03-31', ...(cursor ? { cursor } : {}) });
    assert.equal(r.status, 200, r.text);
    tamanos.push(r.json.entries.length);
    vistos.push(...r.json.entries.map((e: any) => e.id));
    const fechas = r.json.entries.map((e: any) => e.date);
    assert.deepEqual(fechas, [...fechas].sort().reverse(), 'de la más reciente a la más antigua');
    cursor = r.json.nextCursor ?? '';
    if (!cursor) break;
  }
  assert.deepEqual(tamanos, [50, 50, 20]);
  assert.equal(new Set(vistos).size, 120, 'sin repetidos');
  assert.ok(vistos.every((id) => id.startsWith('pag-')), 'nada fuera del período');
});

test('Libro diario: el número de asiento se busca en toda la base', async () => {
  const r = await entries({ from: '2030-03-01', to: '2030-03-31', numero: 'fuera-2031-01-01' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.entries.map((e: any) => e.id), ['fuera-2031-01-01']);
  assert.equal(r.json.nextCursor, null);
});

test('Facturas: período, número exacto y solo=lista sin catálogos', async () => {
  const todas = (await company().collection('facturas').get()).docs.map((d) => d.data());
  const una = todas.find((f) => f.numero)!;
  const porNumero = await call('facturacion/list', 'GET', { user: A.owner, query: { companyId: A.companyId, numero: una.numero } });
  assert.equal(porNumero.status, 200, porNumero.text);
  assert.deepEqual(porNumero.json.facturas.map((f: any) => f.numero), [una.numero]);

  const anio = una.fechaEmision.slice(0, 4);
  const lista = await call('facturacion/list', 'GET', { user: A.owner, query: { companyId: A.companyId, from: `${anio}-01-01`, to: `${anio}-12-31`, solo: 'lista' } });
  assert.equal(lista.status, 200, lista.text);
  assert.equal(lista.json.clientes, undefined, 'sin catálogos');
  assert.equal(lista.json.facturas.length, todas.filter((f) => String(f.fechaEmision).startsWith(anio)).length);

  const vacio = await call('facturacion/list', 'GET', { user: A.owner, query: { companyId: A.companyId, from: '1990-01-01', to: '1990-12-31' } });
  assert.equal(vacio.json.facturas.length, 0);
  assert.ok(Array.isArray(vacio.json.clientes), 'la carga completa sí trae catálogos');
});

test('Auditoría: el período funciona con fechas guardadas como fecha y hora', async () => {
  const p1 = await call('auditoria/list', 'GET', { user: A.owner, query: { companyId: A.companyId, from: '2030-05-01', to: '2030-05-31' } });
  assert.equal(p1.status, 200, p1.text);
  assert.equal(p1.json.records.length, 50);
  const p2 = await call('auditoria/list', 'GET', { user: A.owner, query: { companyId: A.companyId, from: '2030-05-01', to: '2030-05-31', cursor: p1.json.nextCursor } });
  assert.equal(p2.json.records.length, 10);
  assert.equal(p2.json.nextCursor, null);
});

test('Cuentas por cobrar: solo facturas con saldo', async () => {
  const r = await call('accounts-receivable/list', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  assert.equal(r.status, 200, r.text);
  const conSaldo = (await company().collection('facturas').get()).docs.filter((d) => Number(d.data().saldoPendiente) > 0).length;
  assert.equal(r.json.invoices.length, conSaldo);
  assert.ok(conSaldo > 0);
});

test('otra empresa no pagina la lista de A', async () => {
  const r = await call('accounting/entries', 'GET', { user: B.owner, query: { companyId: A.companyId, from: '2030-03-01', to: '2030-03-31' } });
  assert.equal(r.status, 403);
});
