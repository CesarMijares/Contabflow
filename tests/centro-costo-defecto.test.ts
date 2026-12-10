/** Centro de costo por defecto en ventas y compras (ítem 65): reglas puras. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centerForDocument, centerForPosting, usableCenter } from '../src/lib/cost-centers';

const centers = [
  { id: 'ven', code: 'VEN', name: 'Ventas', active: true },
  { id: 'adm', code: 'ADM', name: 'Administración', active: true },
  { id: 'old', code: 'OLD', name: 'Cerrado', active: false },
];
const defaults = { sales: 'ven', purchases: 'adm' };

test('usableCenter: solo centros que existen y están activos', () => {
  assert.equal(usableCenter(centers, 'ven'), 'ven');
  assert.equal(usableCenter(centers, 'old'), '');
  assert.equal(usableCenter(centers, 'nada'), '');
  assert.equal(usableCenter(centers, undefined), '');
});

test('documento: sin dato usa el de por defecto; vacío es "sin centro" a propósito', () => {
  assert.deepEqual(centerForDocument(centers, defaults, 'sales', undefined, false), { id: 'ven' });
  assert.deepEqual(centerForDocument(centers, defaults, 'purchases', null, false), { id: 'adm' });
  assert.deepEqual(centerForDocument(centers, defaults, 'sales', '', false), { id: '' });
  assert.deepEqual(centerForDocument(centers, defaults, 'sales', 'adm', false), { id: 'adm' });
});

test('documento: rechaza centros inactivos o inexistentes y respeta la obligatoriedad', () => {
  assert.match((centerForDocument(centers, defaults, 'sales', 'old', false) as { error: string }).error, /OLD está inactivo/);
  assert.match((centerForDocument(centers, defaults, 'sales', 'zzz', false) as { error: string }).error, /no existe/);
  assert.ok('error' in centerForDocument(centers, defaults, 'sales', '', true));
  assert.ok('error' in centerForDocument(centers, { sales: '', purchases: '' }, 'sales', undefined, true));
  // Un por defecto que se desactivó no se usa en silencio.
  assert.deepEqual(centerForDocument(centers, { sales: 'old', purchases: '' }, 'sales', undefined, false), { id: '' });
});

test('asiento automático: nunca bloquea', () => {
  assert.equal(centerForPosting(centers, defaults, 'sales', undefined), 'ven');
  assert.equal(centerForPosting(centers, defaults, 'sales', ''), '');
  assert.equal(centerForPosting(centers, defaults, 'sales', 'adm'), 'adm');
  assert.equal(centerForPosting(centers, defaults, 'sales', 'old'), '', 'inactivo: sin centro, sin error');
});
