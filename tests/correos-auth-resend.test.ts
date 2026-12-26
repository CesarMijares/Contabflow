import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { setEmailTransportForTests, type EmailTransport } from '../src/lib/email';
import {
  GENERIC_RESET_MESSAGE,
  authEmailStatus,
  buildPasswordResetEmail,
  buildVerificationEmail,
  processAuthEmailRequest,
  sendAuthEmail,
  type AuthEmailDeps,
  type AuthEmailUser,
} from '../src/lib/auth-email';

const ORIGIN = 'https://contabflow.vercel.app';
const ENLACE_CLAVE = `${ORIGIN}/auth/action?mode=resetPassword&oobCode=abc`;
const ENLACE_VERIFICACION = `${ORIGIN}/auth/action?mode=verifyEmail&oobCode=xyz`;

after(() => {
  setEmailTransportForTests(null);
  delete process.env.EMAIL_FROM;
  delete process.env.VERCEL_ENV;
});

test('el correo de clave lleva el enlace propio y aviso de ignorar si no se pidió', () => {
  const { subject, html, text } = buildPasswordResetEmail(ENLACE_CLAVE);
  assert.match(subject, /contraseña nueva/);
  assert.ok(text.includes(ENLACE_CLAVE));
  assert.match(text, /Si no pediste este cambio, ignora este correo/);
  assert.match(html, /Crea tu contraseña nueva/);
  assert.ok(!html.includes('firebaseapp.com'));
});

test('el correo de verificación lleva el enlace propio y aviso de ignorar', () => {
  const { subject, html, text } = buildVerificationEmail(ENLACE_VERIFICACION);
  assert.match(subject, /Confirma tu correo/);
  assert.ok(text.includes(ENLACE_VERIFICACION));
  assert.match(text, /Si no creaste una cuenta en ContabFlow, ignora este correo/);
  assert.match(html, /Confirma tu correo/);
});

test('sendAuthEmail envía con Resend simulado y reporta sent', async () => {
  process.env.EMAIL_FROM = 'ContabFlow <facturas@iatalenthub.com>';
  process.env.VERCEL_ENV = 'preview';
  const enviados: Parameters<EmailTransport>[0][] = [];
  setEmailTransportForTests(async (message) => {
    enviados.push(message);
    return { id: 're_auth_1' };
  });
  const result = await sendAuthEmail('clave', 'pruebascontabflow+clave@iatalenthub.com', ENLACE_CLAVE);
  assert.equal(result.status, 'sent');
  assert.equal(enviados.length, 1);
  assert.ok(enviados[0].text.includes(ENLACE_CLAVE));
});

test('sin configuración el estado es skipped y nunca se afirma como enviado', async () => {
  delete process.env.EMAIL_FROM;
  setEmailTransportForTests(null);
  const result = await sendAuthEmail('verificacion', 'pruebascontabflow+verifica@iatalenthub.com', ENLACE_VERIFICACION);
  assert.equal(result.status, 'skipped');
  const estado = authEmailStatus(result);
  assert.equal(estado.status, 'skipped');
  assert.match(estado.message, /El correo no salió/);
  assert.equal(authEmailStatus({ status: 'error', error: 'Resend 500' }).status, 'error');
  assert.match(authEmailStatus({ status: 'error', error: 'Resend 500' }).message, /El correo no salió/);
});

function depsConUsuario(user: AuthEmailUser | null, registro: string[] = []): AuthEmailDeps {
  return {
    getUserByEmail: async () => user,
    generateLink: async (kind) =>
      `https://contabflow-abc123.firebaseapp.com/__/auth/action?mode=${kind === 'clave' ? 'resetPassword' : 'verifyEmail'}&oobCode=CODIGO&apiKey=clave-vencida`,
    send: async (kind, email, link) => {
      registro.push(`${kind}:${email}:${link}`);
      return { status: 'sent', id: 're_1' };
    },
    audit: async (kind, email, outcome) => {
      registro.push(`audit:${kind}:${email}:${outcome}`);
    },
  };
}

test('clave: con cuenta genera, reescribe a /auth/action sin apiKey y envía', async () => {
  const registro: string[] = [];
  const user = { email: 'ana@empresa.com', emailVerified: true, disabled: false };
  const { outcome } = await processAuthEmailRequest('clave', ' Ana@Empresa.com ', ORIGIN, depsConUsuario(user, registro));
  assert.equal(outcome, 'sent');
  assert.ok(registro[0].includes(`${ORIGIN}/auth/action?mode=resetPassword&oobCode=CODIGO`));
  assert.ok(!registro[0].includes('apiKey'));
  assert.ok(!registro[0].includes('firebaseapp.com'));
  assert.equal(registro[1], 'audit:clave:ana@empresa.com:sent');
});

test('clave: sin cuenta no genera ni envía, y la respuesta pública es la genérica', async () => {
  const registro: string[] = [];
  const { outcome } = await processAuthEmailRequest('clave', 'nadie@empresa.com', ORIGIN, depsConUsuario(null, registro));
  assert.equal(outcome, 'not-found');
  assert.deepEqual(registro, ['audit:clave:nadie@empresa.com:not-found']);
  // La ruta devuelve siempre este mensaje, exista o no la cuenta.
  assert.match(GENERIC_RESET_MESSAGE, /Si el correo tiene una cuenta/);
});

test('verificación: correo ya confirmado no reenvía; sin confirmar sí envía', async () => {
  const registro: string[] = [];
  const confirmado = { email: 'ana@empresa.com', emailVerified: true, disabled: false };
  const r1 = await processAuthEmailRequest('verificacion', 'ana@empresa.com', ORIGIN, depsConUsuario(confirmado, registro));
  assert.equal(r1.outcome, 'already-verified');
  assert.deepEqual(registro, ['audit:verificacion:ana@empresa.com:already-verified']);

  const sinConfirmar = { email: 'ana@empresa.com', emailVerified: false, disabled: false };
  const r2 = await processAuthEmailRequest('verificacion', 'ana@empresa.com', ORIGIN, depsConUsuario(sinConfirmar, registro));
  assert.equal(r2.outcome, 'sent');
  assert.ok(registro[1].includes('mode=verifyEmail'));
});

test('cuenta deshabilitada y correo inválido no generan enlaces', async () => {
  const registro: string[] = [];
  const deshabilitada = { email: 'ana@empresa.com', emailVerified: false, disabled: true };
  assert.equal(
    (await processAuthEmailRequest('clave', 'ana@empresa.com', ORIGIN, depsConUsuario(deshabilitada, registro))).outcome,
    'disabled'
  );
  assert.equal(
    (await processAuthEmailRequest('clave', 'no-es-correo', ORIGIN, depsConUsuario(deshabilitada, registro))).outcome,
    'invalid-email'
  );
  assert.ok(registro.every((linea) => linea.startsWith('audit:')));
});

test('un fallo al generar o enviar queda como error interno, sin filtrar enlaces', async () => {
  const user = { email: 'ana@empresa.com', emailVerified: true, disabled: false };
  const deps: AuthEmailDeps = {
    ...depsConUsuario(user),
    generateLink: async () => {
      throw new Error('auth/internal-error');
    },
  };
  const { outcome, result } = await processAuthEmailRequest('clave', 'ana@empresa.com', ORIGIN, deps);
  assert.equal(outcome, 'error');
  assert.equal(result, undefined);
});

test('límite de frecuencia: las reglas de correo de autenticación existen y son razonables', async () => {
  // rate-limit.ts importa firebase-admin; se verifica el texto para no exigir credenciales.
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/lib/rate-limit.ts', import.meta.url), 'utf8');
  assert.match(src, /authEmail: \{ limit: 5, windowSeconds: 3600 \}/);
  assert.match(src, /authEmailIp: \{ limit: 20, windowSeconds: 3600 \}/);
  const ruta = fs.readFileSync(new URL('../src/app/api/auth/correo-clave/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /enforceRateLimit\('authEmailIp', ip\)/);
  assert.match(ruta, /enforceRateLimit\('authEmail', email\)/);
  assert.match(ruta, /GENERIC_RESET_MESSAGE/);
});
