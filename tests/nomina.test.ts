/** Nómina e IESS (ítem 43): cálculo puro con las cifras del prototipo p43 (noviembre 2026). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAYROLL_ACCOUNTS,
  buildPayrollEntry,
  computeLine,
  incomeTaxWithholding,
  paramsFor,
  patronalTotal,
  reserveDays,
  sanitizeEmployee,
  totalsOf,
  validCedula,
  validatePayroll,
  workedDays,
  type Employee,
  type PayrollAccountKey,
  type ResolvedAccount,
} from '../src/lib/payroll';

const P = paramsFor(2026);
const base: Omit<Employee, 'id' | 'nombre' | 'sueldo' | 'fechaIngreso'> = {
  cedula: '1710034065',
  decimoTercero: 'acumulado',
  decimoCuarto: 'acumulado',
  fondosReserva: 'rol',
  cargas: 0,
  gastosProyectados: 0,
  activo: true,
};
const ana: Employee = { ...base, id: 'ana', nombre: 'Ana Lucía Torres', sueldo: 2400, fechaIngreso: '2023-03-01', cargas: 2, gastosProyectados: 6000, centroCostoId: 'ADM' };
const diego: Employee = { ...base, id: 'diego', nombre: 'Diego Paredes', sueldo: 600, fechaIngreso: '2025-02-10', decimoTercero: 'mensual', decimoCuarto: 'mensual', fondosReserva: 'iess', centroCostoId: 'VEN' };
const karla: Employee = { ...base, id: 'karla', nombre: 'Karla Mena', sueldo: 482, fechaIngreso: '2026-06-01', decimoTercero: 'mensual', centroCostoId: 'ADM' };

const rol = () => [
  computeLine(ana, 2026, 11, undefined, P),
  computeLine(diego, 2026, 11, { horas50: 6, anticipos: 50 }, P),
  computeLine(karla, 2026, 11, undefined, P),
];

test('parámetros 2026: SBU 482, 9,45 % personal y 12,15 % patronal; décimos sin aporte', () => {
  assert.equal(P.sbu, 482);
  assert.equal(P.personal, 9.45);
  assert.equal(patronalTotal(P), 12.15);
  assert.equal(P.decimosAportan, false);
  assert.equal(P.canasta, 821.8);
  assert.equal(paramsFor(2027).sbu, 500);
  assert.equal(paramsFor(2030).anioBase, 2027);
  assert.equal(paramsFor(2026, { secap: 0, decimosAportan: true }).secap, 0);
});

test('líneas del prototipo p43 al centavo', () => {
  const [a, d, k] = rol();
  assert.deepEqual([a.base, a.aportePersonal, a.aportePatronal, a.fondosReservaPagado, a.retencionIr, a.neto], [2400, 226.8, 291.6, 199.92, 21.49, 2351.63]);
  assert.deepEqual([d.horasExtra, d.base, d.decimoTerceroPagado, d.decimoCuartoPagado, d.fondosReservaIess, d.totalIngresos, d.neto], [22.5, 622.5, 51.88, 40.17, 51.85, 714.55, 605.72]);
  assert.deepEqual([k.fondosReserva, k.decimoTerceroPagado, k.totalIngresos, k.neto], [0, 40.17, 522.17, 476.62]);
});

test('totales y asiento cuadrado en 4.740,64', () => {
  const lines = rol();
  const t = totalsOf(lines);
  assert.equal(t.neto, 3433.97);
  assert.equal(t.iessPorPagar, 808.82);
  assert.equal(t.costoEmpresa, 4740.64);
  assert.equal(t.decimoTerceroProvision, 200);
  assert.equal(t.decimoCuartoProvision, 80.34);
  const accounts = Object.fromEntries(PAYROLL_ACCOUNTS.map((a) => [a.key, { id: a.id, code: a.code, name: a.name }])) as Record<PayrollAccountKey, ResolvedAccount>;
  const entry = buildPayrollEntry(lines, accounts, 'noviembre 2026');
  const debe = Math.round(entry.reduce((s, l) => s + l.debe, 0) * 100) / 100;
  const haber = Math.round(entry.reduce((s, l) => s + l.haber, 0) * 100) / 100;
  assert.equal(debe, 4740.64);
  assert.equal(haber, 4740.64);
  // Gastos separados por centro de costo; pasivos sin centro.
  const sueldos = entry.filter((l) => l.accountId === 'nomina_sueldos');
  assert.deepEqual(sueldos.map((l) => [l.centroCostoId, l.debe]).sort(), [['ADM', 2882], ['VEN', 622.5]]);
  assert.ok(entry.filter((l) => l.haber > 0).every((l) => !l.centroCostoId));
});

test('IR: proyección, rebaja con tope de canastas y reparto de lo que falta', () => {
  const r = incomeTaxWithholding({
    year: 2026,
    month: 11,
    baseMes: 2400,
    aporteMes: 226.8,
    sueldoBase: 2400,
    aporteBase: 226.8,
    emp: ana,
    ytd: { meses: 0, gravado: 0, aporte: 0, retenido: 0 },
    params: P,
  });
  assert.equal(r.detalle.baseAnual, 26078.4);
  assert.equal(r.detalle.impuestoAnual, 1337.85);
  assert.equal(r.detalle.topeGastos, 9039.8);
  assert.equal(r.detalle.rebaja, 1080);
  assert.equal(r.retencion, 21.49);
  // Con roles aprobados que retuvieron de menos, el faltante se reparte en los meses que quedan.
  const ytd = { meses: 10, gravado: 24000, aporte: 2268, retenido: 100 };
  const r2 = incomeTaxWithholding({ year: 2026, month: 11, baseMes: 2400, aporteMes: 226.8, sueldoBase: 2400, aporteBase: 226.8, emp: ana, ytd, params: P });
  assert.equal(r2.retencion, Math.round(((257.85 - 100) / 2) * 100) / 100);
  // Sueldo básico: sin impuesto.
  assert.equal(computeLine(karla, 2026, 11, undefined, P).retencionIr, 0);
});

test('días trabajados, ingreso a mitad de mes y fondos de reserva desde el aniversario', () => {
  assert.equal(workedDays({ fechaIngreso: '2026-11-16' }, 2026, 11), 15);
  assert.equal(workedDays({ fechaIngreso: '2026-12-01' }, 2026, 11), 0);
  assert.equal(workedDays({ fechaIngreso: '2020-01-01', fechaSalida: '2026-11-10' }, 2026, 11), 10);
  assert.equal(workedDays({ fechaIngreso: '2020-01-01', fechaSalida: '2026-02-28' }, 2026, 2), 30);
  assert.equal(reserveDays({ fechaIngreso: '2025-11-21' }, 2026, 11, 30), 10);
  assert.equal(reserveDays({ fechaIngreso: '2025-12-01' }, 2026, 11, 30), 0);
  const nueva = computeLine({ ...karla, fechaIngreso: '2026-11-16' }, 2026, 11, undefined, P);
  assert.equal(nueva.sueldoMes, 241);
  assert.equal(nueva.decimoCuarto, 20.08);
});

test('interruptor de décimos: si la ley entra en vigor, aportan', () => {
  const con = computeLine(karla, 2026, 11, undefined, paramsFor(2026, { decimosAportan: true }));
  assert.equal(con.aportePersonal, Math.round((482 + 40.17 + 40.17) * 0.0945 * 100) / 100);
});

test('validaciones de ficha y rol', () => {
  assert.equal(validCedula('1710034065'), true);
  assert.equal(validCedula('1710034066'), false);
  assert.ok('error' in sanitizeEmployee({ nombre: 'X', cedula: '123', fechaIngreso: '2026-01-01', sueldo: 500 }));
  assert.ok('error' in sanitizeEmployee({ nombre: 'X', cedula: '1710034065', fechaIngreso: '2026-01-01', sueldo: 0 }));
  const ok = sanitizeEmployee({ nombre: ' Ana ', cedula: '171003406-5', fechaIngreso: '2026-01-01', sueldo: '500', cargas: 9 });
  assert.ok('employee' in ok && ok.employee.cargas === 5 && ok.employee.cedula === '1710034065');
  const neg = computeLine(karla, 2026, 11, { anticipos: 900 }, P);
  assert.match(String(validatePayroll([neg])), /negativo/);
});
