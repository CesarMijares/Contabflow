/** Calendario de vencimientos por noveno dígito del RUC (punto 46). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaOrdinario, fechaRdep, fechaVencimiento, novenoDigito, obligaciones, proximosVencimientos, vencimientosDelMes } from '../src/lib/tax-calendar';

test('día ordinario del 10 al 28 según el noveno dígito', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(diaOrdinario), [10, 12, 14, 16, 18, 20, 22, 24, 26, 28]);
  assert.equal(novenoDigito('1790012345001'), 4);
  assert.equal(novenoDigito('123'), null);
});

test('fin de semana pasa al siguiente día hábil (casos publicados del ATS de agosto 2026)', () => {
  assert.equal(fechaVencimiento(2026, 8, 4), '2026-08-17'); // domingo 16 → lunes 17
  assert.equal(fechaVencimiento(2026, 8, 7), '2026-08-24'); // sábado 22 → lunes 24
  assert.equal(fechaVencimiento(2026, 8, 1), '2026-08-11'); // lunes 10 es feriado → martes 11
});

test('feriado seguido de fin de semana', () => {
  assert.equal(fechaVencimiento(2026, 5, 8), '2026-05-26'); // dom 24 → lun 25 feriado → mar 26
});

test('si el traslado cambia de mes, se adelanta al último día hábil del mes', () => {
  assert.equal(fechaVencimiento(2026, 2, 0), '2026-02-27'); // sábado 28-feb → viernes 27
});

test('obligaciones según el perfil fiscal', () => {
  assert.deepEqual(obligaciones({ ruc: '1790012345001' }), ['iva_mensual', 'retenciones', 'ats_mensual', 'renta', 'rdep', 'anticipo_utilidades']);
  assert.deepEqual(obligaciones({ ruc: '1712345678001', contribuyente_rimpe: true }), ['iva_semestral', 'ats_semestral', 'renta']);
  assert.deepEqual(obligaciones({ ruc: '1712345678001', negocio_popular: true, contribuyente_rimpe: true }), ['renta']);
  assert.deepEqual(obligaciones({ ruc: '1712345678001' }), ['iva_mensual', 'renta']);
});

test('próximos vencimientos de una sociedad con dígito 4 en diciembre de 2026', () => {
  const hoy = new Date('2026-12-08T17:00:00Z');
  const lista = proximosVencimientos({ ruc: '1790012345001' }, { hoy, horizonteDias: 45 });
  const iva = lista.find((d) => d.kind === 'iva_mensual' && d.periodo === 'noviembre 2026');
  assert.equal(iva?.vence, '2026-12-16');
  assert.equal(iva?.diasRestantes, 8);
  const ats = lista.find((d) => d.kind === 'ats_mensual' && d.periodo === 'octubre 2026');
  assert.equal(ats?.vence, '2026-12-16');
  assert.ok(lista.every((d) => d.diasRestantes >= 0 && d.diasRestantes <= 45));
  assert.ok(lista.some((d) => d.periodo === 'diciembre 2026' && d.vence === '2027-01-18')); // sábado 16 → lunes 18
});

test('el IVA semestral vence en enero y julio; la renta de personas naturales en marzo', () => {
  const enero = proximosVencimientos({ ruc: '1712345678001', contribuyente_rimpe: true }, { hoy: new Date('2027-01-02T17:00:00Z'), horizonteDias: 30 });
  assert.ok(enero.some((d) => d.kind === 'iva_semestral' && d.periodo === 'julio–diciembre 2026'));
  const marzo = proximosVencimientos({ ruc: '1712345678001' }, { hoy: new Date('2027-03-01T17:00:00Z'), horizonteDias: 30 });
  assert.ok(marzo.some((d) => d.kind === 'renta' && d.periodo === 'ejercicio 2026'));
});

test('sin feriados cargados para el año no inventa fechas', () => {
  assert.deepEqual(proximosVencimientos({ ruc: '1790012345001' }, { hoy: new Date('2028-03-01T17:00:00Z') }), []);
});

test('traslados 2027: fin de semana, feriado y adelanto si cruza de mes', () => {
  assert.equal(fechaVencimiento(2027, 1, 1), '2027-01-11'); // dom 10 → lun 11
  assert.equal(fechaVencimiento(2027, 2, 0), '2027-02-26'); // dom 28-feb → vie 26 (adelanto)
  assert.equal(fechaVencimiento(2027, 3, 9), '2027-03-29'); // vie 26 Viernes Santo → lun 29
  assert.equal(fechaVencimiento(2027, 3, 0), '2027-03-29'); // dom 28 → lun 29
  assert.equal(fechaVencimiento(2027, 5, 7), '2027-05-25'); // sáb 22 → lun 24 Pichincha → mar 25
  assert.equal(fechaVencimiento(2027, 5, 8), '2027-05-25'); // lun 24 feriado → mar 25
  assert.equal(fechaVencimiento(2027, 8, 1), '2027-08-10'); // lun 9 feriado → mar 10
  assert.equal(fechaVencimiento(2027, 10, 8), '2027-10-25'); // dom 24 → lun 25
});

test('tabla 2027 mes a mes para dígito 1 (IVA mensual)', () => {
  const esperado = ['2027-01-11','2027-02-10','2027-03-10','2027-04-12','2027-05-10','2027-06-10',
    '2027-07-12','2027-08-10','2027-09-10','2027-10-11','2027-11-10','2027-12-10'];
  assert.deepEqual(esperado.map((_, i) => fechaVencimiento(2027, i + 1, 1)), esperado);
});

test('RDEP 2027 con fechas especiales por dígito y traslado a hábil', () => {
  assert.equal(fechaRdep(2027, 1), '2027-01-21');
  assert.equal(fechaRdep(2027, 2), '2027-01-25'); // sáb 23 → lun 25
  assert.equal(fechaRdep(2027, 6), '2027-01-29'); // dom 31-ene cruzaría de mes → vie 29
  assert.equal(fechaRdep(2027, 0), '2027-02-10'); // dom 7 → lun 8 y mar 9 Carnaval → mié 10
});

test('renta 2027 según régimen: PN general marzo, sociedad abril, PN RIMPE mayo', () => {
  const hoy = { hoy: new Date('2027-01-01T17:00:00Z') };
  const mesRenta = (perfil: object) => [3, 4, 5].find((m) =>
    vencimientosDelMes(perfil as never, 2027, m, hoy).some((d) => d.kind === 'renta'));
  assert.equal(mesRenta({ ruc: '1712345678001' }), 3);
  assert.equal(mesRenta({ ruc: '1790012345001' }), 4);
  assert.equal(mesRenta({ ruc: '1790012345001', contribuyente_rimpe: true }), 4);
  assert.equal(mesRenta({ ruc: '1712345678001', contribuyente_rimpe: true }), 5);
  assert.equal(mesRenta({ ruc: '1712345678001', negocio_popular: true }), 5);
});

test('RIMPE 2027: IVA y retenciones semestrales ene/jul, ATS semestral feb/ago', () => {
  const perfil = { ruc: '1712345678001', contribuyente_rimpe: true, agente_retencion: true };
  const hoy = { hoy: new Date('2027-01-01T17:00:00Z') };
  const ene = vencimientosDelMes(perfil, 2027, 1, hoy).map((d) => d.kind);
  assert.ok(ene.includes('iva_semestral') && ene.includes('retenciones_semestral'));
  assert.ok(!ene.includes('iva_mensual') && !ene.includes('retenciones'));
  assert.ok(vencimientosDelMes(perfil, 2027, 2, hoy).some((d) => d.kind === 'ats_semestral'));
  assert.ok(vencimientosDelMes(perfil, 2027, 7, hoy).some((d) => d.kind === 'retenciones_semestral'));
  assert.ok(vencimientosDelMes(perfil, 2027, 8, hoy).some((d) => d.kind === 'ats_semestral'));
});

test('anticipo utilidades 2027 en cuotas ago/sep/oct solo sociedades', () => {
  const hoy = { hoy: new Date('2027-01-01T17:00:00Z') };
  for (const mes of [8, 9, 10]) {
    assert.ok(vencimientosDelMes({ ruc: '1790012345001' }, 2027, mes, hoy)
      .some((d) => d.kind === 'anticipo_utilidades'));
  }
  assert.ok(!vencimientosDelMes({ ruc: '1712345678001' }, 2027, 8, hoy)
    .some((d) => d.kind === 'anticipo_utilidades'));
});

test('obligaciones anuales 2027 solo con su bandera de perfil', () => {
  const hoy = { hoy: new Date('2027-01-01T17:00:00Z') };
  const perfil = { ruc: '1712345678001', anexo_gastos_personales: true, rebefics: true,
    adi: true, declaracion_patrimonial: true, opr_ipt: true, ict: true, isd_anual: true,
    proyeccion_gastos: true };
  const kinds = (mes: number) => vencimientosDelMes(perfil, 2027, mes, hoy).map((d) => d.kind);
  assert.ok(kinds(2).includes('agp') && kinds(2).includes('rebefics') && kinds(2).includes('proyeccion_gastos'));
  assert.ok(kinds(4).includes('isd_anual'));
  assert.ok(kinds(5).includes('adi') && kinds(5).includes('patrimonial') && kinds(5).includes('opr_ipt'));
  assert.ok(kinds(7).includes('ict'));
  assert.ok(!vencimientosDelMes({ ruc: '1712345678001' }, 2027, 2, hoy).some((d) => d.kind === 'agp'));
});
