/**
 * Formulario 103 y RDEP (ítem 44) por las rutas reales: retención autorizada de una compra, rol de
 * nómina aprobado, cuadre con contabilidad, declaración, pago, anulación y anexo anual.
 */
process.env.MFA_ENFORCE = 'false';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { adminDb } from '@/lib/firebase-admin';
import { postWithholdingAccounting } from '@/lib/withholding-authorized';
import { call } from './harness';
import { seedTenant, PERFIL_A, PERFIL_B, type Tenant } from './seed';

let A: Tenant;
let B: Tenant;
const company = () => adminDb.collection('companies').doc(A.companyId);
const f103 = (periodo = '2026-11', user = A.owner) => call('tributos-sri/f103', 'GET', { user, query: { companyId: A.companyId, periodo } });
const accion = (body: Record<string, unknown>) => call('tributos-sri/f103', 'POST', { user: A.owner, body: { companyId: A.companyId, periodo: '2026-11', ...body } });

before(async () => {
  A = await seedTenant(PERFIL_A);
  B = await seedTenant(PERFIL_B);
  // Compra de noviembre con retención 312 (2 %) autorizada y contabilizada.
  const compra = await call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: A.proveedores[0].nombre, ruc: A.proveedores[0].ruc },
      fecha: '2026-11-05',
      numeroDocumento: '001-001-000009001',
      formaPago: 'credito',
      items: [{ productId: A.ids.productos[0], nombre: A.producto.nombre, codigo: A.producto.codigo, cantidad: 100, precioCompra: 10, precioVenta: 12.5, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(compra.status, 200, compra.text);
  const compraId = compra.json.compraId ?? compra.json.id;
  const retRef = company().collection('retenciones').doc('ret-nov');
  await retRef.set({
    numero: '001-001-000000077',
    compraId,
    fechaEmision: '2026-11-06',
    estadoSRI: 'AUTORIZADO',
    lineas: [{ impuesto: '1', codigo: '312', concepto: 'Bienes', baseImponible: 1000, porcentaje: 2, valorRetenido: 20 }],
    totalRenta: 20,
    totalIva: 0,
    total: 20,
  });
  const cont = await postWithholdingAccounting(A.companyId, 'ret-nov');
  assert.equal(cont.contabilizada, true, JSON.stringify(cont));
  // Compra sin retención y sin causal verificada de no sujeción: no entra al 332, queda en aviso.
  const sin = await call('compras/create', 'POST', {
    user: A.contador,
    body: {
      companyId: A.companyId,
      proveedor: { id: A.ids.proveedores[0], nombre: A.proveedores[0].nombre, ruc: A.proveedores[0].ruc },
      fecha: '2026-11-20',
      numeroDocumento: '001-001-000009002',
      formaPago: 'credito',
      items: [{ productId: A.ids.productos[0], nombre: A.producto.nombre, codigo: A.producto.codigo, cantidad: 10, precioCompra: 10, precioVenta: 12.5, ivaPorcentaje: 15 }],
    },
  });
  assert.equal(sin.status, 200, sin.text);
  // Nómina: una empleada con retención de IR, rol de noviembre aprobado.
  const emp = await call('nomina/empleados', 'POST', {
    user: A.owner,
    body: { companyId: A.companyId, employee: { nombre: 'Ana Lucía Torres', cedula: '1710034065', sueldo: 2400, fechaIngreso: '2023-03-01', cargas: 2, gastosProyectados: 6000 } },
  });
  assert.equal(emp.status, 200, emp.text);
  const rol = await call('nomina', 'POST', { user: A.owner, body: { companyId: A.companyId, periodo: '2026-11' } });
  assert.equal(rol.status, 200, rol.text);
});

test('103 de noviembre: retención 312, relación de dependencia 302, compra sin causal fuera del 332 y cuadre', async () => {
  const r = await f103();
  assert.equal(r.status, 200, r.text);
  const fila = (c: string) => r.json.rows.find((x: any) => x.codigo === c);
  assert.deepEqual([fila('302').base, fila('302').retenido, fila('302').casilleroRetenido], [2400, 21.49, '352']);
  assert.deepEqual([fila('312').base, fila('312').retenido, fila('312').casilleroRetenido], [1000, 20, '362']);
  assert.equal(fila('332'), undefined);
  assert.ok(r.json.avisos.some((a: string) => /sin causal verificada, no incluido en 332/.test(a)), JSON.stringify(r.json.avisos));
  assert.equal(r.json.totals.retenido, 41.49);
  assert.equal(r.json.cuadre.saldoPorEnterar, 41.49);
  assert.equal(r.json.cuadre.cuadra, true);
  assert.equal(r.json.vence, '2026-12-16');
  assert.equal(r.json.declaracion.estado, 'por_declarar');
});

test('declarar, pagar una sola vez, anular el pago y reabrir', async () => {
  assert.equal((await accion({ accion: 'pagar', fecha: '2026-12-10', cuentaId: '1100' })).status, 409);
  assert.equal((await accion({ accion: 'declarar', numeroFormulario: 'abc', fecha: '2026-12-10' })).status, 400);
  const dec = await accion({ accion: 'declarar', numeroFormulario: '871234567890', fecha: '2026-12-10' });
  assert.equal(dec.status, 200, dec.text);
  assert.equal((await accion({ accion: 'declarar', numeroFormulario: '871234567890', fecha: '2026-12-10' })).status, 409);

  const pago = await accion({ accion: 'pagar', fecha: '2026-12-10', cuentaId: '1100' });
  assert.equal(pago.status, 200, pago.text);
  assert.equal(pago.json.monto, 41.49);
  const lines = (await company().collection('journal_lines').where('entryId', '==', 'f103-2026-11-pago').get()).docs.map((d) => d.data());
  assert.equal(lines.find((l) => l.accountId === 'retenciones_renta')?.debe, 20);
  assert.equal(lines.find((l) => l.accountId === 'nomina_retencion_ir')?.debe, 21.49);
  assert.equal(lines.find((l) => l.accountId === '1100')?.haber, 41.49);
  assert.equal((await accion({ accion: 'pagar', fecha: '2026-12-10', cuentaId: '1100' })).status, 409);
  assert.equal((await accion({ accion: 'reabrir' })).status, 409);
  const rev = await call('accounting/reverse-entry', 'POST', { user: A.owner, body: { companyId: A.companyId, entryId: 'f103-2026-11-pago' } });
  assert.equal(rev.status, 400);

  const anula = await accion({ accion: 'anular-pago' });
  assert.equal(anula.status, 200, anula.text);
  assert.equal((await company().collection('journal_entries').doc('f103-2026-11-pago').get()).data()!.status, 'REVERSED');
  const otra = await accion({ accion: 'pagar', fecha: '2026-12-11', cuentaId: '1100' });
  assert.equal(otra.json.entryId, 'f103-2026-11-pago-2');
  await accion({ accion: 'anular-pago' });
  const reabre = await accion({ accion: 'reabrir' });
  assert.equal(reabre.status, 200, reabre.text);
  assert.equal((await f103()).json.declaracion.estado, 'por_declarar');
});

test('RDEP 2026: totales desde los roles aprobados y meses faltantes', async () => {
  const r = await call('tributos-sri/rdep', 'GET', { user: A.owner, query: { companyId: A.companyId, year: '2026' } });
  assert.equal(r.status, 200, r.text);
  const ana = r.json.empleados[0];
  assert.equal(ana.cedula, '1710034065');
  assert.equal(ana.meses, 1);
  assert.equal(ana.sueldos, 2400);
  assert.equal(ana.retenido, 21.49);
  assert.equal(ana.mesesFaltantes.length, 11);
  assert.equal(r.json.mesesAprobados, 1);
  assert.equal(r.json.novenoDigito, 4);
});

test('RDEP XML: bloqueado sin gastos por rubro; con la ficha completa se descarga', async () => {
  const q = { companyId: A.companyId, year: '2026', formato: 'xml' };
  // La empleada tiene gastos proyectados (6000) sin desglose: el anexo no se puede generar.
  const json = await call('tributos-sri/rdep', 'GET', { user: A.owner, query: { companyId: A.companyId, year: '2026' } });
  assert.equal(json.json.xml.listo, false);
  assert.equal(json.json.xmlTexto, undefined);
  const bloqueado = await call('tributos-sri/rdep', 'GET', { user: A.owner, query: q });
  assert.equal(bloqueado.status, 422, bloqueado.text);
  assert.ok(bloqueado.json.errores.some((e: string) => e.includes('por rubro')));

  const empleados = await call('nomina/empleados', 'GET', { user: A.owner, query: { companyId: A.companyId } });
  const ana = (empleados.json.employees ?? empleados.json.empleados ?? empleados.json).find((e: any) => e.cedula === '1710034065');
  const upd = await call('nomina/empleados', 'PATCH', {
    user: A.owner,
    body: {
      companyId: A.companyId,
      id: ana.id,
      employee: { ...ana, id: undefined, apellidos: 'Torres', nombres: 'Ana Lucía', gastosDetalle: { vivienda: 3000, salud: 2000, educacion: 1000 } },
    },
  });
  assert.equal(upd.status, 200, upd.text);
  const r = await call('tributos-sri/rdep', 'GET', { user: A.owner, query: q });
  assert.equal(r.status, 200, r.text);
  assert.match(r.text, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(r.text, /<idRet>1710034065<\/idRet>/);
  assert.match(r.text, /<apellidoTrab>Torres<\/apellidoTrab>\s*<nombreTrab>Ana Lucia<\/nombreTrab>/);
  assert.match(r.text, /<deducVivienda>3000.00<\/deducVivienda>/);
  assert.match(r.text, /<valRet>21.49<\/valRet>/);
  const despues = await call('tributos-sri/rdep', 'GET', { user: A.owner, query: { companyId: A.companyId, year: '2026' } });
  assert.equal(despues.json.xml.listo, true);
  assert.equal(despues.json.empleados[0].gastosProyectados, 6000);
});

test('aislamiento: otra empresa no ve el 103 ni el RDEP', async () => {
  assert.equal((await f103('2026-11', B.owner)).status, 403);
  const r = await call('tributos-sri/rdep', 'GET', { user: B.owner, query: { companyId: A.companyId, year: '2026' } });
  assert.equal(r.status, 403);
  const xml = await call('tributos-sri/rdep', 'GET', { user: B.owner, query: { companyId: A.companyId, year: '2026', formato: 'xml' } });
  assert.equal(xml.status, 403);
});
