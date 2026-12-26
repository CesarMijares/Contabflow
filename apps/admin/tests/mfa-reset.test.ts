import assert from 'node:assert/strict';
import test from 'node:test';
import { can } from '../src/lib/access';
import { documentoRevocacionSesion, validarReinicioMfa } from '../src/lib/mfa-reset';

test('solo el superadmin puede reiniciar la verificación en dos pasos', () => {
  assert.equal(can('superadmin', 'mfa:reset'), true);
  assert.equal(can('soporte', 'mfa:reset'), false);
  assert.equal(can('operaciones', 'mfa:reset'), false);
  assert.equal(can('lectura', 'mfa:reset'), false);
  assert.equal(can(null, 'mfa:reset'), false);
});

test('el reinicio exige correo válido, motivo y confirmación exacta', () => {
  const ok = validarReinicioMfa({
    email: ' Persona@Ejemplo.ec ',
    motivo: 'Secreto TOTP cifrado con clave anterior',
    confirmacion: 'persona@ejemplo.ec',
  });
  assert.deepEqual(ok, {
    ok: true,
    value: { email: 'persona@ejemplo.ec', motivo: 'Secreto TOTP cifrado con clave anterior' },
  });

  assert.equal(validarReinicioMfa({ email: 'sin-arroba', motivo: 'motivo suficiente', confirmacion: 'sin-arroba' }).ok, false);
  assert.equal(validarReinicioMfa({ email: 'a@b.ec', motivo: 'corto', confirmacion: 'a@b.ec' }).ok, false);
  assert.equal(validarReinicioMfa({ email: 'a@b.ec', motivo: '', confirmacion: 'a@b.ec' }).ok, false);
  assert.equal(validarReinicioMfa({ email: 'a@b.ec', motivo: 'motivo suficiente', confirmacion: 'otra@b.ec' }).ok, false);
  assert.equal(validarReinicioMfa({}).ok, false);
});

test('la revocación de sesiones invalida el MFA verificado anterior', () => {
  const ahora = new Date('2026-12-26T05:00:00.000Z');
  const doc = documentoRevocacionSesion(ahora);
  assert.equal(doc.status, 'revoked');
  assert.equal(doc.mfaVerifiedAt, null);
  assert.equal(doc.revokedAt, ahora);
  assert.match(doc.revokedReason, /verificación en dos pasos/);
});
