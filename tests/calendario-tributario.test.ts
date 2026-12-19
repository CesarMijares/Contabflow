/** Calendario de vencimientos por noveno dígito del RUC (punto 46). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaOrdinario, fechaVencimiento, novenoDigito, obligaciones, proximosVencimientos } from '../src/lib/tax-calendar';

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
  assert.deepEqual(obligaciones({ ruc: '1790012345001' }), ['iva_mensual', 'retenciones', 'ats_mensual', 'renta']);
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
