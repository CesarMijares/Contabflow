import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
  buildVerificationEmail,
} from '../src/lib/auth-email';

const ENLACE = 'https://contabflow.vercel.app/auth/action?mode=resetPassword&oobCode=abc';

test('M-08: los correos de enlace dicen que vence en 1 hora y sirve una vez', () => {
  for (const correo of [buildPasswordResetEmail(ENLACE), buildVerificationEmail(ENLACE)]) {
    assert.match(correo.text, /vence en 1 hora/);
    assert.match(correo.text, /solo sirve una vez/);
    assert.match(correo.html, /vence en 1 hora/);
  }
});

test('M-01: el aviso de cambio de contraseña dice que se cerraron las sesiones', () => {
  const { subject, text } = buildPasswordChangedEmail();
  assert.match(subject, /contraseña de ContabFlow cambió/);
  assert.match(text, /cerramos todas tus sesiones/);
  assert.match(text, /Si no fuiste tú/);
});

test('M-03: el dos pasos es obligatorio para dueño y administrador de empresa', () => {
  const guard = readFileSync(new URL('../src/lib/mfa-guard.ts', import.meta.url), 'utf8');
  assert.match(guard, /role === 'owner' \|\| role === 'admin'/);
});

test('M-08: abrir el enlace de verificación no lo aplica sin clic', () => {
  const pagina = readFileSync(
    new URL('../src/app/(auth)/auth/action/page.tsx', import.meta.url),
    'utf8'
  );
  // Al cargar solo se revisa el código y se pide confirmación.
  assert.match(pagina, /setStatus\('confirm'\)/);
  assert.match(pagina, /Confirmar mi correo/);
  // La contraseña nueva se guarda por el servidor (M-01), no directo a Firebase.
  assert.match(pagina, /\/api\/auth\/reset-password/);
  assert.ok(!pagina.includes('confirmResetPassword'));
});

test('M-04: el registro exige aceptar Términos y Privacidad', () => {
  const form = readFileSync(new URL('../src/components/auth/signup-form.tsx', import.meta.url), 'utf8');
  assert.match(form, /acepta-legal/);
  assert.match(form, /disabled=\{loading \|\| !aceptaLegal\}/);
  const profile = readFileSync(
    new URL('../src/app/api/auth/profile/route.ts', import.meta.url),
    'utf8'
  );
  assert.match(profile, /legalAcceptedSource: 'registro'/);
});
