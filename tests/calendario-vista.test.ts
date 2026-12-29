/** Calendario tributario B+C: vencimientos por mes, feriados, traslados y etiquetas de la línea de tiempo. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feriadosDelMes, motivoTraslado, proximosVencimientos, tituloCorto, vencimientosDelMes } from '../src/lib/tax-calendar';
import { layoutTimelineLabels } from '../src/lib/timeline-labels';

const hoy = new Date('2026-12-08T17:00:00Z');
const sociedad = { ruc: '1790000010001' }; // noveno dígito 1

test('vencimientos de diciembre 2026 para el dígito 1: tres el jueves 10', () => {
  const dic = vencimientosDelMes(sociedad, 2026, 12, { hoy });
  assert.deepEqual(dic.map((v) => v.vence), ['2026-12-10', '2026-12-10', '2026-12-10']);
  assert.deepEqual(dic.map(tituloCorto), ['IVA (104) nov', 'Retenciones (103) nov', 'ATS oct']);
  assert.ok(dic.every((v) => v.diasRestantes === 2));
});

test('un mes ya pasado da días negativos y no entra en los próximos', () => {
  const nov = vencimientosDelMes(sociedad, 2026, 11, { hoy });
  assert.ok(nov.length > 0 && nov.every((v) => v.diasRestantes < 0));
  assert.ok(proximosVencimientos(sociedad, { hoy }).every((v) => v.diasRestantes >= 0));
});

test('proximosVencimientos incluye el RDEP 2027 de la sociedad', () => {
  const lista = proximosVencimientos(sociedad, { hoy, horizonteDias: 45 });
  // Calendario SRI 2027: RDEP dígito 1 vence el 21-ene-2027; una sociedad
  // es empleadora potencial y el calendario se lo avisa sin bandera extra.
  assert.deepEqual([...new Set(lista.map((v) => v.vence))], ['2026-12-10', '2027-01-11', '2027-01-21']);
  assert.ok(lista.some((v) => v.kind === 'rdep' && v.vence === '2027-01-21'));
});

test('feriados y motivo del traslado', () => {
  assert.deepEqual(feriadosDelMes(2026, 12), ['2026-12-25']);
  assert.equal(motivoTraslado(2027, 1, 1), 'El 10 cae domingo: el SRI lo pasa al lunes 11.');
  assert.equal(motivoTraslado(2026, 8, 1), 'El 10 es feriado: el SRI lo pasa al martes 11.');
  assert.equal(motivoTraslado(2026, 12, 1), null);
  assert.deepEqual(vencimientosDelMes(sociedad, 2028, 1, { hoy }), []);
});

test('las etiquetas de la línea de tiempo no se enciman', () => {
  const placed = layoutTimelineLabels(
    [
      { id: 'hoy', pos: 0, text: 'Hoy · 8 dic', prefer: 'bottom' },
      { id: 'a', pos: 0.06, text: '10 dic · 3 declaraciones', prefer: 'top' },
      { id: 'b', pos: 1, text: '11 ene · 3 declaraciones', prefer: 'top' },
      { id: 'f', pos: 0.5, text: '25 dic · Feriado', prefer: 'bottom', strict: true },
    ],
    340
  );
  const byId = Object.fromEntries(placed.map((p) => [p.id, p]));
  assert.equal(byId.a.row, 'top');
  assert.equal(byId.b.row, 'bottom'); // no cabe arriba en un celular
  assert.equal(byId.b.align, 'right');
  assert.equal(byId.f.row, null); // feriado solo abajo; si no cabe, se oculta
  const wide = layoutTimelineLabels(
    [
      { id: 'a', pos: 0.06, text: '10 dic · 3 declaraciones', prefer: 'top' },
      { id: 'b', pos: 1, text: '11 ene · 3 declaraciones', prefer: 'top' },
    ],
    1100
  );
  assert.deepEqual(wide.map((p) => p.row), ['top', 'top']);
});
