import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildMemberAddedEmail,
  buildMemberRemovedEmail,
  buildRoleChangedEmail,
  buildSessionsRevokedEmail,
} from '../src/lib/member-notice-email';

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

test('M-07: aviso a quien fue agregado a una empresa', () => {
  const { subject, text } = buildMemberAddedEmail({ empresa: 'Comercial Andina', role: 'accountant' });
  assert.match(subject, /Te agregaron a Comercial Andina/);
  assert.match(text, /rol Contador/);
  assert.match(text, /rechaza la invitación/);
});

test('M-16: avisos de cambio de rol y de eliminación', () => {
  const cambio = buildRoleChangedEmail({ empresa: 'Andina', roleAnterior: 'vendedor', roleNuevo: 'auxiliar_contable' });
  assert.match(cambio.subject, /cambió a Auxiliar contable/);
  const baja = buildMemberRemovedEmail({ empresa: 'Andina' });
  assert.match(baja.subject, /Te retiraron de Andina/);
  assert.match(baja.text, /cerramos tus sesiones/);
});

test('M-11: aviso por correo de sesiones revocadas', () => {
  const { subject, text } = buildSessionsRevokedEmail({ cantidad: 3 });
  assert.match(subject, /Se cerraron sesiones/);
  assert.match(text, /3 sesiones/);
});

test('M-02: los enlaces de invitación no se guardan en la membresía', () => {
  const invitar = leer('../src/app/api/company/users/route.ts');
  assert.ok(!invitar.includes('invitationLink: links.passwordResetLink,\n        verificationLink'));
  assert.match(invitar, /invitationLink: null/);
  const reenviar = leer('../src/app/api/company/users/[userId]/reenviar/route.ts');
  assert.ok(!reenviar.includes('invitationLink: links.passwordResetLink,\n        verificationLink'));
});

test('M-09 y M-10: contador entra a su estudio y el login compuerta el dos pasos', () => {
  const contexto = leer('../src/contexts/auth-context.tsx');
  assert.match(contexto, /modo === 'contador' \? '\/estudio'/);
  assert.match(contexto, /access\?\.mfaPending/);
  assert.match(contexto, /\/dos-pasos\?next=/);
});

test('M-12: política de sesiones por defecto más estricta para dueño y admin', () => {
  const sesiones = leer('../src/app/api/security/sessions/route.ts');
  assert.match(sesiones, /defaultPolicyForRole/);
  assert.match(sesiones, /inactivityHours: 24, maxActiveSessions: 3/);
});
