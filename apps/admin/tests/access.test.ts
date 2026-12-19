import assert from 'node:assert/strict';
import test from 'node:test';
import { can, evaluateAccess, isAllowedEmail, parseAllowedDomains, parseAllowedEmails, parseInternalRole } from '../src/lib/access';

test('dominios permitidos: default y configuración', () => {
  assert.deepEqual(parseAllowedDomains(''), ['iatalenthub.com']);
  assert.deepEqual(parseAllowedDomains(' @IATALENTHUB.com, ejemplo.ec '), ['iatalenthub.com', 'ejemplo.ec']);
  assert.equal(isAllowedEmail('persona@iatalenthub.com', undefined, []), true);
  assert.equal(isAllowedEmail('persona@sub.iatalenthub.com', undefined, []), false);
  assert.equal(isAllowedEmail('persona@gmail.com', undefined, []), false);
  assert.equal(isAllowedEmail('sin-arroba', undefined, []), false);
});

test('correos exactos permitidos fuera del dominio interno', () => {
  assert.deepEqual(parseAllowedEmails(' Jefe@Gmail.com, otro@ejemplo.ec, sin-arroba '), ['jefe@gmail.com', 'otro@ejemplo.ec']);
  assert.equal(isAllowedEmail('jefe@gmail.com', ['iatalenthub.com'], ['jefe@gmail.com']), true);
  assert.equal(isAllowedEmail('otro@gmail.com', ['iatalenthub.com'], ['jefe@gmail.com']), false);
});

test('roles y matriz de permisos', () => {
  assert.equal(parseInternalRole(' SOPORTE '), 'soporte');
  assert.equal(parseInternalRole('admin'), null);
  assert.equal(can('superadmin', 'equipo:manage'), true);
  assert.equal(can('soporte', 'soporte:reply'), true);
  assert.equal(can('soporte', 'billing:write'), false);
  assert.equal(can('operaciones', 'billing:write'), true);
  assert.equal(can('lectura', 'auditoria:view'), true);
  assert.equal(can('lectura', 'soporte:reply'), false);
  assert.equal(can(null, 'panel:view'), false);
});

test('acceso exige correo verificado, dominio, rol y MFA', () => {
  const base = {
    email: 'persona@iatalenthub.com',
    emailVerified: true,
    role: 'soporte',
    mfaEnabled: true,
    mfaVerified: true,
  };
  assert.deepEqual(evaluateAccess(base), { ok: true, role: 'soporte' });
  assert.deepEqual(evaluateAccess({ ...base, emailVerified: false }), { ok: false, code: 'EMAIL_NOT_VERIFIED' });
  assert.deepEqual(evaluateAccess({ ...base, email: 'persona@gmail.com', allowedEmails: [] }), { ok: false, code: 'DOMAIN_NOT_ALLOWED' });
  assert.deepEqual(
    evaluateAccess({ ...base, email: 'jefe@gmail.com', role: 'superadmin', allowedEmails: ['jefe@gmail.com'] }),
    { ok: true, role: 'superadmin' },
  );
  assert.deepEqual(evaluateAccess({ ...base, role: null }), { ok: false, code: 'ROLE_REQUIRED' });
  assert.deepEqual(evaluateAccess({ ...base, mfaEnabled: false }), { ok: false, code: 'MFA_ENROLL_REQUIRED' });
  assert.deepEqual(evaluateAccess({ ...base, mfaVerified: false }), { ok: false, code: 'MFA_REQUIRED' });
});
