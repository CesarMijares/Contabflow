/**
 * Nómina e IESS (ítem 43) por las rutas reales: fichas, rol de noviembre 2026 con las cifras del
 * prototipo p43, aprobación con asiento, pagos de netos e IESS, décimos acumulados, anulación
 * y aislamiento entre empresas.
 */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const company = () => adminDb.collection('companies').doc(A.companyId);
const ids: Record<string, string> = {};

/** Cédula válida a partir de 9 dígitos (provincia 17). */
function cedula(nueve: string) {
  const coef = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  const s = coef.reduce((acc, c, i) => {
    const v = Number(nueve[i]) * c;
    return acc + (v > 9 ? v - 9 : v);
  }, 0);
  return nueve + ((10 - (s % 10)) % 10);
}

const nomina = (method: string, body: Record<string, unknown> = {}, user = A.owner) =>
  method === 'GET'
    ? call('nomina', 'GET', { user, query: { companyId: A.companyId, ...(body as Record<string, string>) } })
    : call('nomina', method, { user, body: { companyId: A.companyId, ...body } });

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  const fichas = [
    { key: 'ana', nombre: 'Ana Lucía Torres', cedula: cedula('171234567'), cargo: 'Contadora', sueldo: 2400, fechaIngreso: '2023-03-01', cargas: 2, gastosProyectados: 6000 },
    { key: 'diego', nombre: 'Diego Paredes', cedula: cedula('171234568'), cargo: 'Vendedor', sueldo: 600, fechaIngreso: '2025-02-10', decimoTercero: 'mensual', decimoCuarto: 'mensual', fondosReserva: 'iess' },
    { key: 'karla', nombre: 'Karla Mena', cedula: cedula('171234569'), cargo: 'Asistente', sueldo: 482, fechaIngreso: '2026-06-01', decimoTercero: 'mensual' },
  ];
  for (const { key, ...employee } of fichas) {
    const r = await call('nomina/empleados', 'POST', { user: A.owner, body: { companyId: A.companyId, employee } });
    assert.equal(r.status, 200, r.text);
    ids[key] = r.json.id;
  }
});

test('fichas: cédula inválida y duplicada se rechazan', async () => {
  const mala = await call('nomina/empleados', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, employee: { nombre: 'X', cedula: '1712345670', sueldo: 500, fechaIngreso: '2026-01-01' } },
  });
  assert.equal(mala.status, 400);
  const dup = await call('nomina/empleados', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, employee: { nombre: 'Otra', cedula: cedula('171234567'), sueldo: 500, fechaIngreso: '2026-01-01' } },
  });
  assert.equal(dup.status, 409);
});

test('borrador de noviembre 2026 = prototipo p43', async () => {
  const put = await nomina('PUT', { periodo: '2026-11', novedades: { [ids.diego]: { horas50: 6, anticipos: 50 } } });
  assert.equal(put.status, 200, put.text);
  const r = await nomina('GET', { periodo: '2026-11' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.approved, false);
  assert.equal(r.json.totals.neto, 3433.97);
  assert.equal(r.json.totals.iessPorPagar, 808.82);
  assert.equal(r.json.totals.costoEmpresa, 4740.64);
  assert.equal(r.json.lines.find((l: any) => l.employeeId === ids.ana).retencionIr, 21.49);
});

test('aprobar: asiento cuadrado, reusa cuentas existentes y crea las que faltan', async () => {
  const r = await nomina('POST', { periodo: '2026-11' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.entryId, 'nomina-2026-11');
  const lines = (await company().collection('journal_lines').where('entryId', '==', 'nomina-2026-11').get()).docs.map((d) => d.data());
  const debe = Math.round(lines.reduce((s, l) => s + Number(l.debe), 0) * 100) / 100;
  const haber = Math.round(lines.reduce((s, l) => s + Number(l.haber), 0) * 100) / 100;
  assert.equal(debe, 4740.64);
  assert.equal(haber, 4740.64);
  // La empresa ya tenía 5200 «Sueldos y salarios» y 2200 «Sueldos por pagar».
  assert.equal(lines.find((l) => l.accountName === 'Sueldos y salarios')?.accountCode, '5200');
  assert.equal(lines.find((l) => l.accountName === 'Sueldos por pagar')?.haber, 3433.97);
  assert.equal(lines.find((l) => l.accountName === 'IESS por pagar')?.haber, 808.82);
  assert.ok((await company().collection('chart_of_accounts').doc('nomina_iess_pagar').get()).exists);

  const rol = await nomina('GET', { periodo: '2026-11' });
  assert.equal(rol.json.approved, true);
  // El rol aprobado no cambia aunque cambie la ficha.
  await call('nomina/empleados', 'PATCH', {
    user: A.owner,
    body: { companyId: A.companyId, id: ids.karla, employee: { ...rol.json.employees.find((e: any) => e.id === ids.karla), sueldo: 900 } },
  });
  assert.equal((await nomina('GET', { periodo: '2026-11' })).json.totals.neto, 3433.97);
  assert.equal((await nomina('PUT', { periodo: '2026-11', novedades: {} })).status, 409);
  assert.equal((await nomina('POST', { periodo: '2026-11' })).status, 409);
  // El reverso genérico de asientos no aplica a la nómina.
  const rev = await call('accounting/reverse-entry', 'POST', { user: A.owner, body: { companyId: A.companyId, entryId: 'nomina-2026-11' } });
  assert.equal(rev.status, 400);
});

test('décimos acumulados: saldo y pago', async () => {
  const antes = await nomina('GET', { periodo: '2026-11' });
  const ana = antes.json.pendientes.find((p: any) => p.id === ids.ana);
  assert.deepEqual([ana.decimoTercero, ana.decimoCuarto], [200, 40.17]);
  const r = await call('nomina/pagos', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, concepto: 'decimoTercero', fecha: '2026-12-20', cuentaId: '1100', empleadoIds: [ids.ana] },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.monto, 200);
  const despues = await nomina('GET', { periodo: '2026-11' });
  assert.equal(despues.json.pendientes.find((p: any) => p.id === ids.ana)?.decimoTercero ?? 0, 0);
  const otra = await call('nomina/pagos', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, concepto: 'decimoTercero', fecha: '2026-12-20', cuentaId: '1100', empleadoIds: [ids.ana] },
  });
  assert.equal(otra.status, 400);
});

test('pagos de netos e IESS: una vez cada uno; con pagos no se anula la aprobación', async () => {
  const pagar = (concepto: string) =>
    call('nomina/pagos', 'POST', { user: A.owner, body: { companyId: A.companyId, concepto, periodo: '2026-11', fecha: '2026-12-01', cuentaId: '1100' } });
  const netos = await pagar('netos');
  assert.equal(netos.status, 200, netos.text);
  assert.equal(netos.json.monto, 3433.97);
  assert.equal((await pagar('netos')).status, 409);
  const iess = await pagar('iess');
  assert.equal(iess.json.monto, 808.82);
  const cuentaMala = await call('nomina/pagos', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, concepto: 'iess', periodo: '2026-11', fecha: '2026-12-01', cuentaId: 'nomina_iess_pagar' },
  });
  assert.equal(cuentaMala.status, 400);
  assert.equal((await nomina('DELETE', { periodo: '2026-11' })).status, 409);
});

test('orden del año: no se aprueba octubre después de noviembre; diciembre parte de lo retenido', async () => {
  const oct = await nomina('POST', { periodo: '2026-10' });
  assert.equal(oct.status, 409);
  assert.match(oct.json.error, /en orden/);
  // Diciembre usa el sueldo nuevo de Karla (900) y lo retenido hasta noviembre.
  const dic = await nomina('GET', { periodo: '2026-12' });
  const anaDic = dic.json.lines.find((l: any) => l.employeeId === ids.ana);
  assert.ok(anaDic.ir.retenidoAntes > 0);
  assert.equal(dic.json.lines.find((l: any) => l.employeeId === ids.karla).sueldo, 900);
});

test('anular la aprobación sin pagos: asiento contrario y vuelve a borrador', async () => {
  const ap = await nomina('POST', { periodo: '2026-12' });
  assert.equal(ap.status, 200, ap.text);
  const r = await nomina('DELETE', { periodo: '2026-12' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.reversalId, 'nomina-2026-12-reverso');
  assert.equal((await company().collection('journal_entries').doc('nomina-2026-12').get()).data()!.status, 'REVERSED');
  assert.equal((await nomina('GET', { periodo: '2026-12' })).json.approved, false);
  const otraVez = await nomina('POST', { periodo: '2026-12' });
  assert.equal(otraVez.json.entryId, 'nomina-2026-12-2');
});

test('aislamiento: otra empresa no ve ni toca la nómina', async () => {
  assert.equal((await nomina('GET', { periodo: '2026-11' }, B.owner)).status, 403);
  assert.equal((await nomina('POST', { periodo: '2026-09' }, B.owner)).status, 403);
  const r = await call('nomina/empleados', 'GET', { user: B.owner, query: { companyId: B.companyId } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.employees.length, 0);
});
