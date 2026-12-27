import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buscarCompraDuplicada } from '../src/lib/compra-duplicada';
import { vencimientosPorAvisar, buildTaxReminder } from '../src/lib/tax-deadline-notice';

test('M-22: duplicada por proveedor+documento+total; anulada no cuenta', () => {
  const existentes = [
    { id: 'a', proveedorId: 'p1', numeroDocumento: '001-001-000000123', total: 115, estado: 'Pendiente' },
    { id: 'b', proveedorId: 'p1', numeroDocumento: '001-001-000000124', total: 50, estado: 'Anulada' },
  ];
  assert.equal(buscarCompraDuplicada(existentes, { proveedorId: 'p1', numeroDocumento: '001-001-000000123', total: 115 })?.id, 'a');
  assert.equal(buscarCompraDuplicada(existentes, { proveedorId: 'p1', numeroDocumento: '001-001-000000124', total: 50 }), null);
  assert.equal(buscarCompraDuplicada(existentes, { proveedorId: 'p2', numeroDocumento: '001-001-000000123', total: 115 }), null);
  assert.equal(buscarCompraDuplicada([{ id: 'c', claveAcceso: '123', estado: 'Pagada' }], { proveedorId: 'p9', claveAcceso: '123', total: 1 })?.id, 'c');
});

test('M-29: solo avisa a 3, 1 y 0 días y el correo lo dice claro', () => {
  const d = (diasRestantes: number) => ({ id: 'iva', kind: 'iva_mensual' as const, titulo: 'IVA mensual', periodo: '2026-12', vence: '2027-01-10', diasRestantes });
  assert.deepEqual(vencimientosPorAvisar([d(5), d(3), d(1), d(0)]).map((x) => x.diasRestantes), [3, 1, 0]);
  const m = buildTaxReminder('Empresa X', [d(0)]);
  assert.match(m.subject, /Hoy vence/);
  assert.match(m.text, /vence hoy/);
});
