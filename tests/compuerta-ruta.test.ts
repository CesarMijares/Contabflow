import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isModuleActive } from '../src/lib/plan-matrix';

test('compuerta ruta: Básico sin módulo no entra, con módulo activado sí, Profesional incluido', () => {
  assert.equal(isModuleActive('basic', 'ruta_ventas', {}), false);
  assert.equal(isModuleActive('basic', 'ruta_ventas', { ruta_ventas: true }), true);
  assert.equal(isModuleActive('pro', 'ruta_ventas', {}), true);
  assert.equal(isModuleActive('trial', 'ruta_ventas', {}), true);
});
