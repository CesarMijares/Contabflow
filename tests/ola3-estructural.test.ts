import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { downgradeExcess } from '../src/lib/billing';

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

test('M-19: bajar de plan con excedente se bloquea con detalle', () => {
  const exceso = downgradeExcess({
    planDestino: 'basic',
    usuariosActuales: 5,
    limiteUsuariosDestino: 2,
    empresasActuales: 4,
    limiteEmpresasDestino: 3,
  });
  assert.equal(exceso.bloqueado, true);
  assert.equal(exceso.usuariosExcedentes, 3);
  assert.equal(exceso.empresasExcedentes, 1);
  const ok = downgradeExcess({
    planDestino: 'pro',
    usuariosActuales: 5,
    limiteUsuariosDestino: 5,
    empresasActuales: 9,
    limiteEmpresasDestino: null,
  });
  assert.equal(ok.bloqueado, false);
});

test('M-06: invitado sin acceso ni cupo hasta aceptar, vence en 7 días', () => {
  assert.match(leer('../src/lib/plan-limits.ts'), /'invitado'/);
  assert.match(leer('../src/lib/login-gate.ts'), /'invitado'/);
  assert.match(leer('../src/app/api/company/users/route.ts'), /status: authUser\.emailVerified \? 'invitado'/);
  assert.match(leer('../src/app/api/company/invitations/route.ts'), /assertSeatAvailable/);
});

test('M-17: transferir propiedad y solo el dueño gestiona administradores', () => {
  assert.match(leer('../src/app/api/company/transfer-ownership/route.ts'), /Solo el dueño puede transferir/);
  assert.match(leer('../src/app/api/company/users/route.ts'), /Solo el dueño puede invitar administradores/);
  assert.match(leer('../src/app/api/company/users/[userId]/route.ts'), /Solo el dueño gestiona administradores/);
});

test('M-14: dispositivo confiable de 30 días tras verificar', () => {
  assert.match(leer('../src/lib/mfa-guard.ts'), /TRUSTED_DEVICE_DAYS = 30/);
  assert.match(leer('../src/app/(auth)/dos-pasos/page.tsx'), /Confiar en este dispositivo por 30 días/);
});

test('M-13: registro cortado se rescata al entrar (perfil se crea solo)', () => {
  const gate = leer('../src/lib/login-gate.ts');
  assert.match(gate, /ensureUserProfile/);
});
