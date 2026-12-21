/** Regreso después del login (?next=): solo rutas internas, nunca a otro dominio. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginUrlAfterSessionEnd, loginUrlWithNext, markIntentionalLogout, safeNextPath } from '../src/lib/safe-next';

test('acepta rutas internas con parámetros', () => {
  assert.equal(safeNextPath('/facturacion'), '/facturacion');
  assert.equal(safeNextPath('/facturacion/abc?tab=xml#ride'), '/facturacion/abc?tab=xml#ride');
  assert.equal(safeNextPath('/dos-pasos?next=%2Freports'), '/dos-pasos?next=%2Freports');
});

test('rechaza redirecciones a otros dominios y esquemas', () => {
  for (const malo of [
    'https://evil.test',
    '//evil.test/x',
    '/\\evil.test',
    'javascript:alert(1)',
    '/javascript:alert(1)',
    'evil.test',
    '/ok\r\nSet-Cookie: x',
    `/${'a'.repeat(600)}`,
    '',
    null,
    undefined,
  ]) {
    assert.equal(safeNextPath(malo as string), null, String(malo));
  }
});

test('no vuelve a las pantallas de acceso', () => {
  for (const ruta of ['/login', '/login?next=/x', '/signup', '/forgot-password', '/verificar-correo', '/LOGIN']) {
    assert.equal(safeNextPath(ruta), null, ruta);
  }
});

test('loginUrlWithNext arma el enlace de regreso', () => {
  assert.equal(loginUrlWithNext('/reports?tipo=ventas'), '/login?next=%2Freports%3Ftipo%3Dventas');
  assert.equal(loginUrlWithNext('/'), '/login');
  assert.equal(loginUrlWithNext('/login'), '/login');
});

test('H-12: después de cerrar sesión a propósito el login no lleva «next», y solo esa vez', () => {
  assert.equal(loginUrlAfterSessionEnd('/estudio'), '/login?next=%2Festudio');
  markIntentionalLogout();
  assert.equal(loginUrlAfterSessionEnd('/estudio'), '/login');
  assert.equal(loginUrlAfterSessionEnd('/estudio'), '/login?next=%2Festudio', 'una sesión vencida después sí vuelve');
});
