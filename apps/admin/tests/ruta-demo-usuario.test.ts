import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DEMO_USUARIO_EMAIL, DEMO_USUARIO_MFA, DEMO_USUARIO_ROL,
  evaluarUsuarioDemo, generarContrasenaDemo, membresiaDemoUnica,
  type EstadoUsuarioDemo,
} from '../src/lib/ruta-demo-usuario';

const base: EstadoUsuarioDemo = {
  existeEnAuth: false, companyIds: [], activeCompanyId: null,
  tieneMembresiaDemo: false, marcadoDemo: false, esInterno: false,
  demoCompanyId: 'demo-id',
};

test('identidad fija: correo demo, rol accountant, sin MFA', () => {
  assert.equal(DEMO_USUARIO_EMAIL, 'demo-restaurante@iatalenthub.com');
  assert.equal(DEMO_USUARIO_ROL, 'accountant');
  assert.equal(DEMO_USUARIO_MFA, 'sin-mfa');
});

test('si no existe se crea; si ya es el demo se restablece', () => {
  assert.deepEqual(evaluarUsuarioDemo(base), { ok: true, accion: 'crear' });
  assert.deepEqual(
    evaluarUsuarioDemo({ ...base, existeEnAuth: true, marcadoDemo: true, companyIds: ['demo-id'], activeCompanyId: 'demo-id' }),
    { ok: true, accion: 'restablecer' },
  );
  assert.deepEqual(
    evaluarUsuarioDemo({ ...base, existeEnAuth: true, tieneMembresiaDemo: true, companyIds: ['demo-id'] }),
    { ok: true, accion: 'restablecer' },
  );
});

test('conflicto: otra empresa, rol interno o correo ajeno detienen sin tocar', () => {
  const otra = evaluarUsuarioDemo({ ...base, existeEnAuth: true, marcadoDemo: true, companyIds: ['demo-id', 'real-id'] });
  assert.equal(otra.ok, false);
  if (!otra.ok) assert.match(otra.motivo, /no se reutiliza ni se le quitan accesos/);

  const activaAjena = evaluarUsuarioDemo({ ...base, existeEnAuth: true, marcadoDemo: true, activeCompanyId: 'real-id' });
  assert.equal(activaAjena.ok, false);

  const interno = evaluarUsuarioDemo({ ...base, existeEnAuth: true, marcadoDemo: true, esInterno: true });
  assert.equal(interno.ok, false);
  if (!interno.ok) assert.match(interno.motivo, /rol interno/);

  const ajeno = evaluarUsuarioDemo({ ...base, existeEnAuth: true });
  assert.equal(ajeno.ok, false);
  if (!ajeno.ok) assert.match(ajeno.motivo, /no es el usuario demo/);
});

test('membresía única: solo la empresa demo como accountant', () => {
  assert.deepEqual(membresiaDemoUnica('demo-id'), {
    companyIds: ['demo-id'], activeCompanyId: 'demo-id', role: 'accountant',
  });
});

test('contraseña fuerte, sin ambiguos, en grupos de 4', () => {
  let i = 0;
  const clave = generarContrasenaDemo((max) => (i = (i + 7) % max));
  assert.match(clave, /^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){4}$/);
  assert.equal(clave.replace(/-/g, '').length, 20);
  assert.doesNotMatch(clave, /[0O1lI]/);
  assert.throws(() => generarContrasenaDemo(() => 0, 8));
});

test('la ruta nunca persiste ni audita la contraseña y revoca sesiones', () => {
  const ruta = readFileSync(new URL('../src/app/api/ruta-demo-usuario/route.ts', import.meta.url), 'utf8');
  // La contraseña solo sale en la respuesta final, con no-store.
  assert.match(ruta, /Cache-Control': 'no-store'/);
  assert.equal((ruta.match(/^\s+contrasena,$/gm) ?? []).length, 1);
  for (const linea of ruta.split('\n')) {
    if (/writeAudit|console\./.test(linea)) assert.doesNotMatch(linea, /contrasena/);
  }
  assert.doesNotMatch(ruta, /console\.(log|info|warn|error)/);
  // Restablecer invalida: nueva contraseña en Auth + tokens y sesiones revocados.
  assert.match(ruta, /updateUser\(uid, \{\s*\n?\s*password: contrasena/);
  assert.match(ruta, /revokeRefreshTokens\(uid\)/);
  assert.match(ruta, /usuario_demo_restablecido/);
  // Sin rol interno ni MFA: banderas en falso y documento MFA borrado.
  assert.match(ruta, /isAdmin: false, isSuperAdmin: false, adminPanelAccess: false/);
  assert.match(ruta, /collection\('private'\)\.doc\('mfa'\)/);
  // Exige sembrar primero y confirma el nombre exacto.
  assert.match(ruta, /Primero siembra la demo/);
  assert.match(ruta, /confirmacionDemoValida/);
});
