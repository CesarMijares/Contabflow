import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDimmXml, flattenCasilleros } from '../src/lib/dimm-xml';

test('M-26: XML de casilleros 104 con periodo e identificación', () => {
  assert.deepEqual(flattenCasilleros({ ventas: { cas401: 100 }, resumen: { cas902: 15, otro: 1 } }), { '401': 100, '902': 15 });
  const xml = buildDimmXml({ formulario: '104', ruc: '1790012345001', razonSocial: 'A & B', anio: 2026, mes: 12, casilleros: { ventas: { cas401: 100.5 } } });
  assert.match(xml, /<formulario>104<\/formulario>/);
  assert.match(xml, /A &amp; B/);
  assert.match(xml, /<campo numero="401">100\.50<\/campo>/);
});
