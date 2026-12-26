import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { setEmailTransportForTests, type EmailTransport } from '../src/lib/email';
import {
  buildInviteEmail,
  inviteEmailStatus,
  sendInviteEmail,
} from '../src/lib/company-invite-email';
import { rewriteAuthActionLink } from '../src/lib/auth-action-link';

const INPUT = {
  companyName: 'Ruta Mayorista — PRUEBA',
  role: 'accountant' as const,
  verificationLink: 'https://contabflow.vercel.app/auth/action?mode=verifyEmail&oobCode=abc',
  passwordResetLink: 'https://contabflow.vercel.app/auth/action?mode=resetPassword&oobCode=xyz',
};

after(() => {
  setEmailTransportForTests(null);
  delete process.env.EMAIL_FROM;
  delete process.env.VERCEL_ENV;
});

test('el correo de invitación nombra empresa, rol y los dos enlaces en orden', () => {
  const { subject, html, text } = buildInviteEmail(INPUT);
  assert.match(subject, /Ruta Mayorista — PRUEBA/);
  assert.match(text, /rol de Contador/);
  assert.ok(text.indexOf(INPUT.verificationLink) < text.indexOf(INPUT.passwordResetLink));
  assert.match(text, /Si no esperabas esta invitación, ignora este correo/);
  assert.match(html, /Verifica tu correo/);
  assert.match(html, /Crea tu contraseña/);
});

test('el nombre de la empresa se escapa en el HTML', () => {
  const { html } = buildInviteEmail({ ...INPUT, companyName: 'Empresa <script>alert(1)</script>' });
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;script&gt;/);
});

test('sendInviteEmail envía con Resend simulado y reporta sent', async () => {
  process.env.EMAIL_FROM = 'ContabFlow <facturas@iatalenthub.com>';
  process.env.VERCEL_ENV = 'preview';
  const enviados: Parameters<EmailTransport>[0][] = [];
  setEmailTransportForTests(async (message) => {
    enviados.push(message);
    return { id: 're_invite_1' };
  });
  const result = await sendInviteEmail('pruebascontabflow+invitada@iatalenthub.com', INPUT);
  assert.equal(result.status, 'sent');
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].to, 'pruebascontabflow+invitada@iatalenthub.com');
  assert.match(enviados[0].subject, /ContabFlow/);
});

test('sin configuración de correo el estado es skipped y la UI lo dice con honestidad', async () => {
  delete process.env.EMAIL_FROM;
  setEmailTransportForTests(null);
  const result = await sendInviteEmail('pruebascontabflow+invitada@iatalenthub.com', INPUT);
  assert.equal(result.status, 'skipped');
  const estado = inviteEmailStatus(result);
  assert.equal(estado.status, 'skipped');
  assert.match(estado.message, /El correo no salió/);
  assert.match(estado.message, /Copia los enlaces/);
});

test('un error del proveedor se reporta como error, nunca como enviado', () => {
  const estado = inviteEmailStatus({ status: 'error', error: 'Resend respondió 500' });
  assert.equal(estado.status, 'error');
  assert.match(estado.message, /El correo no salió/);
  assert.equal(inviteEmailStatus({ status: 'sent', id: 're_1' }).status, 'sent');
});

test('el enlace de Firebase se reescribe al handler propio sin la API key incrustada', () => {
  const generado =
    'https://contabflow-abc123.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=CODIGO123&apiKey=CLAVE_VIEJA&continueUrl=https%3A%2F%2Fcontabflow.vercel.app%2Fauth%2Faction&lang=es';
  const reescrito = rewriteAuthActionLink(generado, 'https://contabflow.vercel.app');
  assert.equal(
    reescrito,
    'https://contabflow.vercel.app/auth/action?mode=verifyEmail&oobCode=CODIGO123'
  );
  assert.ok(!reescrito.includes('apiKey'));
  assert.ok(!reescrito.includes('firebaseapp.com'));
});

test('el enlace de clave también se reescribe conservando mode y oobCode', () => {
  const generado =
    'https://contabflow-abc123.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=XYZ-789_abc&apiKey=CLAVE_VIEJA';
  assert.equal(
    rewriteAuthActionLink(generado, 'https://contabflow.vercel.app'),
    'https://contabflow.vercel.app/auth/action?mode=resetPassword&oobCode=XYZ-789_abc'
  );
});

test('un enlace ininterpretable o incompleto se devuelve tal cual', () => {
  assert.equal(rewriteAuthActionLink('no-es-url', 'https://contabflow.vercel.app'), 'no-es-url');
  const sinCodigo = 'https://contabflow-abc123.firebaseapp.com/__/auth/action?mode=verifyEmail';
  assert.equal(rewriteAuthActionLink(sinCodigo, 'https://contabflow.vercel.app'), sinCodigo);
});
