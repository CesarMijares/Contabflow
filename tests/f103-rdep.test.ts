/** Formulario 103 y RDEP (ítem 44): cálculo puro con las cifras del prototipo p44. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildF103, buildRdep, casilleros, causalNoSujeta332 } from '../src/lib/f103-rdep';
import { RETENCIONES_RENTA } from '../src/lib/withholding';
import { computeLine, paramsFor, type Employee, type PayrollLine } from '../src/lib/payroll';

const ret = (id: string, fecha: string, lineas: any[], estadoSRI = 'AUTORIZADO', fechaPagoCredito: string | null = fecha) => ({
  id,
  numero: id,
  fechaEmision: fecha,
  fechaPagoCredito,
  estadoSRI,
  lineas,
});
const renta = (codigo: string, base: number, valor: number) => ({ impuesto: '1', codigo, baseImponible: base, valorRetenido: valor });

test('casilleros: código + 50 en los numéricos y especiales de la guía 103', () => {
  assert.deepEqual(casilleros('303'), { base: '303', retenido: '353' });
  assert.deepEqual(casilleros('312'), { base: '312', retenido: '362' });
  assert.deepEqual(casilleros('303A'), { base: '3030', retenido: '3530' });
  assert.deepEqual(casilleros('312A'), { base: '3120', retenido: '3620' });
  assert.deepEqual(casilleros('312C'), { base: '3121', retenido: '3621' });
  assert.deepEqual(casilleros('343A'), { base: '343', retenido: '393' });
  assert.deepEqual(casilleros('343B'), { base: '3430', retenido: '3450' });
  assert.deepEqual(casilleros('3440'), { base: '3440', retenido: '3940' });
  assert.deepEqual(casilleros('332'), { base: '332', retenido: null });
  // Código sin casillero confirmado en la guía: no se inventa.
  assert.deepEqual(casilleros('304A'), { base: null, retenido: null });
});

test('catálogo: conceptos según la guía 103, porcentajes intactos', () => {
  const concepto = (c: string) => RETENCIONES_RENTA.find((r) => r.codigo === c)!.concepto;
  assert.match(concepto('303'), /comisiones/);
  assert.match(concepto('304'), /docentes/);
  assert.doesNotMatch(concepto('304'), /sin título/);
  assert.match(concepto('308'), /sociedades/);
  assert.match(concepto('310'), /público o privado de carga/);
  for (const c of ['312A', '312C']) {
    assert.match(concepto(c), /avícolas.*pecuarios.*apícolas.*cunícolas.*bioacuáticos.*forestales.*carnes en estado natural.*27\.1/);
  }
  assert.match(concepto('312A'), /al productor/);
  assert.match(concepto('312C'), /al comercializador/);
  // Los porcentajes no se tocaron en esta fase (14 sin confirmar + conflicto 343A pendientes).
  assert.deepEqual(
    Object.fromEntries(RETENCIONES_RENTA.map((r) => [r.codigo, r.porcentaje])),
    { '312': 2, '307': 3, '3440': 3, '303': 10, '303A': 5, '304': 10, '308': 10, '309': 3, '310': 1, '312A': 1, '312C': 1.75, '319': 2, '320': 10, '322': 2, '343': 1, '343A': 2, '343B': 2, '332': 0 }
  );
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
  // Las compras sin retención y sin causal verificada ya no caen en el 332: quedan en aviso.
  assert.deepEqual(
    r.rows.map((x) => [x.codigo, x.base, x.retenido, x.casilleroBase, x.casilleroRetenido]),
    [
      ['302', 3504.5, 21.49, '302', '352'],
      ['303', 1200, 120, '303', '353'],
      ['312', 8450, 169, '312', '362'],
      ['3440', 600, 18, '3440', '3940'],
    ]
  );
  assert.equal(r.totals.base, 13754.5);
  assert.equal(r.totals.retenido, 328.49);
  assert.equal(r.totals.retencionesCompras, 307);
  assert.equal(r.totals.dependencia, 21.49);
  assert.equal(r.avisos.length, 2);
  assert.match(r.avisos[0], /sin autorizar/);
  assert.match(r.avisos[1], /2 compra\(s\).*sin causal verificada, no incluido en 332/);
});

test('103: período por pago/crédito en cuenta, no por emisión (art. 50 LRTI)', () => {
  const retenciones = [
    // Compra de noviembre, comprobante emitido en diciembre: va en noviembre.
    ret('R-nov', '2026-12-03', [renta('312', 1000, 20)], 'AUTORIZADO', '2026-11-28'),
    // Compra de octubre, comprobante emitido en noviembre: no va en noviembre.
    ret('R-oct', '2026-11-04', [renta('312', 500, 10)], 'AUTORIZADO', '2026-10-30'),
    // Sin fecha de pago/crédito consta la emisión y se avisa la limitación.
    ret('R-sin', '2026-11-15', [renta('307', 200, 6)], 'AUTORIZADO', null),
  ];
  const nov = buildF103({ periodo: '2026-11', retenciones, compras: [], rol: null });
  assert.deepEqual(
    nov.rows.map((x) => [x.codigo, x.base, x.retenido]),
    [['307', 200, 6], ['312', 1000, 20]]
  );
  assert.ok(nov.avisos.some((a) => /sin compra vinculada se agruparon por fecha de emisión/.test(a)));
  const dic = buildF103({ periodo: '2026-12', retenciones, compras: [], rol: null });
  assert.equal(dic.rows.length, 0);
});

test('103: 332 solo con causal verificada (tarjeta); el resto queda en aviso', () => {
  const compras = [
    { id: 't1', fecha: '2026-11-05', subtotal: 100, total: 115, formaPago: 'tarjeta_credito', retencionId: null },
    {
      id: 't2',
      fecha: '2026-11-06',
      subtotal: 200,
      total: 230,
      formaPago: 'credito',
      retencionId: null,
      pagos: [{ method: 'combinado', amount: 230, paymentBreakdown: [{ method: 'tarjeta_debito', amount: 230 }] }],
    },
    // Pago parcial con tarjeta: no cubre el total, no verifica la causal.
    { id: 'p1', fecha: '2026-11-07', subtotal: 300, total: 345, formaPago: 'credito', retencionId: null, pagos: [{ method: 'tarjeta_credito', amount: 100 }] },
    // Pago con tarjeta reversado: no cuenta.
    {
      id: 'p2',
      fecha: '2026-11-08',
      subtotal: 50,
      total: 57.5,
      formaPago: 'credito',
      retencionId: null,
      pagos: [{ method: 'tarjeta_credito', amount: 57.5, status: 'reversed' }],
    },
    { id: 's1', fecha: '2026-11-09', subtotal: 400, total: 460, formaPago: 'efectivo', retencionId: null, numeroDocumento: '001-001-000000777' },
  ];
  const r = buildF103({ periodo: '2026-11', retenciones: [], compras, rol: null });
  const fila332 = r.rows.find((x) => x.codigo === '332')!;
  assert.deepEqual([fila332.base, fila332.retenido, fila332.casilleroBase, fila332.documentos], [300, 0, '332', 2]);
  assert.match(fila332.origen, /tarjeta/);
  assert.ok(r.avisos.some((a) => /2 compra\(s\).*332.*causal verificada/.test(a)));
  assert.ok(r.avisos.some((a) => /3 compra\(s\).*sin causal verificada, no incluido en 332.*001-001-000000777/.test(a)));
  assert.equal(causalNoSujeta332({ formaPago: 'credito', total: 100, pagos: [{ method: 'transferencia', amount: 100 }] }), null);
  assert.equal(causalNoSujeta332({ formaPago: 'efectivo', total: 10 }), null);
});

test('103: base 322 = 10 % de la prima (línea nueva y anterior)', () => {
  const r = buildF103({
    periodo: '2026-11',
    retenciones: [
      // Línea nueva: prima 1000 guardada, base ya reducida a 100.
      ret('S1', '2026-11-10', [{ impuesto: '1', codigo: '322', baseImponible: 100, primaSeguro: 1000, valorRetenido: 2 }]),
      // Línea anterior a la corrección: baseImponible era la prima (500) y el retenido autorizado no se recalcula.
      ret('S2', '2026-11-12', [renta('322', 500, 10)]),
    ],
    compras: [],
    rol: null,
  });
  const fila = r.rows.find((x) => x.codigo === '322')!;
  assert.deepEqual([fila.base, fila.retenido, fila.casilleroBase, fila.casilleroRetenido], [150, 12, '322', '372']);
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
