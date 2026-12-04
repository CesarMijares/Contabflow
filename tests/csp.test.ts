/** CSP: nonce y 'strict-dynamic' en páginas normales; política de pago aparte para Datafast. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContentSecurityPolicy } from '../src/lib/csp';

const env = { isLocalDev: false, isPreview: false, firebaseAuthDomain: 'https://ventafacil-i85em.firebaseapp.com' };
const scriptSrc = (csp: string) => csp.split('; ').find((d) => d.startsWith('script-src'))!;

test('páginas normales: nonce + strict-dynamic, sin unsafe-eval en producción', () => {
  const csp = buildContentSecurityPolicy({ nonce: 'abc123', env });
  const s = scriptSrc(csp);
  assert.match(s, /'nonce-abc123'/);
  assert.match(s, /'strict-dynamic'/);
  assert.doesNotMatch(s, /'unsafe-eval'/);
  assert.doesNotMatch(s, /'unsafe-inline'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /frame-src [^;]*https:\/\/ventafacil-i85em\.firebaseapp\.com/);
});

test('página de pago: sin nonce, con unsafe-eval para el widget de Datafast', () => {
  const s = scriptSrc(buildContentSecurityPolicy({ nonce: 'abc', payment: true, env }));
  assert.doesNotMatch(s, /nonce-/);
  assert.match(s, /'unsafe-eval'/);
  assert.match(s, /oppwa\.com/);
});

test('desarrollo local permite eval (recarga en caliente de Next)', () => {
  assert.match(scriptSrc(buildContentSecurityPolicy({ nonce: 'x', env: { ...env, isLocalDev: true } })), /'unsafe-eval'/);
});
