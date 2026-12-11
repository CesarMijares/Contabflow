/** Formulario 103 y RDEP (ítem 44): cálculo puro con las cifras del prototipo p44. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildF103, buildRdep, casilleros } from '../src/lib/f103-rdep';
import { computeLine, paramsFor, type Employee, type PayrollLine } from '../src/lib/payroll';

const ret = (id: string, fecha: string, lineas: any[], estadoSRI = 'AUTORIZADO') => ({ id, numero: id, fechaEmision: fecha, estadoSRI, lineas });
const renta = (codigo: string, base: number, valor: number) => ({ impuesto: '1', codigo, baseImponible: base, valorRetenido: valor });

test('casilleros: código + 50 en los numéricos; 303A = 3030/3530; con letra sin inventar', () => {
  assert.deepEqual(casilleros('303'), { base: '303', retenido: '353' });
  assert.deepEqual(casilleros('312'), { base: '312', retenido: '362' });
  assert.deepEqual(casilleros('303A'), { base: '3030', retenido: '3530' });
  assert.deepEqual(casilleros('332'), { base: '332', retenido: null });
  assert.deepEqual(casilleros('3440'), { base: null, retenido: null });
  assert.deepEqual(casilleros('312A'), { base: null, retenido: null });
});

test('103 de noviembre 2026 = prototipo p44', () => {
  const rolLines = [{ base: 2400, retencionIr: 21.49 }, { base: 622.5, retencionIr: 0 }, { base: 482, retencionIr: 0 }] as PayrollLine[];
  const r = buildF103({
    periodo: '2026-11',
    retenciones: [
      ret('R1', '2026-11-03', [renta('303', 700, 70), { impuesto: '2', codigo: '3', baseImponible: 105, valorRetenido: 105 }]),
      ret('R2', '2026-11-10', [renta('303', 500, 50)]),
      ret('R3', '2026-11-12', [renta('312', 8450, 169)]),
      ret('R4', '2026-11-20', [renta('3440', 600, 18)]),
      ret('R5', '2026-11-25', [renta('312', 1000, 20)], 'No enviado'),
      ret('R6', '2026-10-30', [renta('312', 1000, 20)]),
    ],
    compras: [
      { id: 'c1', fecha: '2026-11-02', subtotal: 500, retencionId: null },
      { id: 'c2', fecha: '2026-11-15', subtotal: 880, retencionId: '' },
      { id: 'c3', fecha: '2026-11-16', subtotal: 999, retencionId: null, estado: 'Anulada' },
      { id: 'c4', fecha: '2026-11-17', subtotal: 300, retencionId: 'R1' },
    ],
    rol: { aprobado: true, lines: rolLines },
  });
  assert.deepEqual(
    r.rows.map((x) => [x.codigo, x.base, x.retenido]),
    [['302', 3504.5, 21.49], ['303', 1200, 120], ['312', 8450, 169], ['3440', 600, 18], ['332', 1380, 0]]
  );
  assert.equal(r.totals.base, 15134.5);
  assert.equal(r.totals.retenido, 328.49);
  assert.equal(r.totals.retencionesCompras, 307);
  assert.equal(r.totals.dependencia, 21.49);
  assert.equal(r.avisos.length, 2);
  assert.match(r.avisos[0], /sin autorizar/);
});

test('103 sin rol aprobado avisa y no incluye 302', () => {
  const r = buildF103({ periodo: '2026-11', retenciones: [], compras: [], rol: { aprobado: false } });
  assert.equal(r.rows.length, 0);
  assert.match(r.avisos[0], /no está aprobado/);
});

const base: Omit<Employee, 'id' | 'nombre' | 'sueldo' | 'fechaIngreso' | 'cedula'> = {
  decimoTercero: 'acumulado',
  decimoCuarto: 'acumulado',
  fondosReserva: 'rol',
  cargas: 0,
  gastosProyectados: 0,
  activo: true,
};

test('RDEP: un año de roles aprobados cuadra con el impuesto anual', () => {
  const ana: Employee = { ...base, id: 'ana', nombre: 'Ana', cedula: '1710034065', sueldo: 2400, fechaIngreso: '2023-03-01', cargas: 2, gastosProyectados: 6000 };
  const karla: Employee = { ...base, id: 'karla', nombre: 'Karla', cedula: '1710034057', sueldo: 482, fechaIngreso: '2026-06-01', decimoTercero: 'mensual' };
  const P = paramsFor(2026);
  const roles: { id: string; year: number; month: number; status: string; lines: PayrollLine[] }[] = [];
  const ytd = new Map<string, { meses: number; gravado: number; aporte: number; retenido: number }>();
  for (let m = 1; m <= 12; m++) {
    const lines = [ana, karla]
      .filter((e) => m >= Number(e.fechaIngreso.slice(5, 7)) || Number(e.fechaIngreso.slice(0, 4)) < 2026)
      .map((e) => computeLine(e, 2026, m, undefined, P, ytd.get(e.id)));
    for (const l of lines) {
      const c = ytd.get(l.employeeId) ?? { meses: 0, gravado: 0, aporte: 0, retenido: 0 };
      ytd.set(l.employeeId, { meses: c.meses + 1, gravado: c.gravado + l.base, aporte: c.aporte + l.aportePersonal, retenido: c.retenido + l.retencionIr });
    }
    roles.push({ id: `2026-${String(m).padStart(2, '0')}`, year: 2026, month: m, status: 'aprobado', lines });
  }
  const pagos = [{ concepto: 'decimoTercero', fecha: '2026-12-20', empleados: [{ id: 'ana', monto: 2400 }] }];
  const r = buildRdep(2026, [ana, karla], roles, pagos);
  const a = r.empleados.find((e) => e.employeeId === 'ana')!;
  assert.equal(a.sueldos, 28800);
  assert.equal(a.aportePersonal, 2721.6);
  assert.equal(a.baseImponible, 26078.4);
  assert.equal(a.impuestoCausado, 1337.85);
  assert.equal(a.rebaja, 1080);
  assert.equal(a.decimoTercero, 2400);
  assert.equal(a.retenido, 257.85);
  assert.equal(a.cuadra, true);
  const k = r.empleados.find((e) => e.employeeId === 'karla')!;
  assert.equal(k.meses, 7);
  assert.equal(k.mesesEsperados, 7);
  assert.deepEqual(k.mesesFaltantes, []);
  assert.equal(k.retenido, 0);
  assert.equal(r.mesesAprobados, 12);
});

test('RDEP: meses sin rol se avisan y lo no retenido aparece como diferencia', () => {
  const ana: Employee = { ...base, id: 'ana', nombre: 'Ana', cedula: '1710034065', sueldo: 2400, fechaIngreso: '2023-03-01', cargas: 0 };
  const P = paramsFor(2026);
  const roles = [{ id: '2026-12', year: 2026, month: 12, status: 'aprobado', lines: [computeLine(ana, 2026, 12, undefined, P)] }];
  const r = buildRdep(2026, [ana], roles, []);
  const a = r.empleados[0];
  assert.equal(a.meses, 1);
  assert.equal(a.mesesFaltantes.length, 11);
  // Diciembre retuvo suponiendo 11 meses previos con el mismo sueldo; con un solo rol el impuesto
  // del anexo es 0, así que el RDEP no cuadra y lo muestra como diferencia (retenido de más).
  assert.equal(a.impuestoCausado, 0);
  assert.ok(a.retenido > 0);
  assert.equal(a.cuadra, false);
  assert.equal(a.diferencia, -a.retenido);
});
