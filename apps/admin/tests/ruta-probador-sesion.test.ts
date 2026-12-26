import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cabecerasProbador, documentoRevocacionProbador, documentoSesionEfimera,
  elegirSesionReutilizable, sesionSirveParaApi,
} from '../src/lib/ruta-probador-sesion';

const AHORA = new Date('2026-12-25T23:00:00Z').getTime();
const hace = (ms: number) => new Date(AHORA - ms);
const HORA = 3600_000;

test('una sesión activa con MFA reciente sirve; sin MFA o vencida, no', () => {
  assert.equal(sesionSirveParaApi(
    { id: 's1', status: 'active', lastSeenAt: hace(HORA), mfaVerifiedAt: hace(HORA) }, AHORA), true);
  // El caso del fallo: sesión sin MFA verificado no pasa mfa-guard.
  assert.equal(sesionSirveParaApi(
    { id: 's2', status: 'active', lastSeenAt: hace(HORA) }, AHORA), false);
  assert.equal(sesionSirveParaApi(
    { id: 's3', status: 'active', lastSeenAt: hace(HORA), mfaVerifiedAt: hace(13 * HORA) }, AHORA), false);
  assert.equal(sesionSirveParaApi(
    { id: 's4', status: 'revoked', lastSeenAt: hace(HORA), mfaVerifiedAt: hace(HORA) }, AHORA), false);
  assert.equal(sesionSirveParaApi(
    { id: 's5', status: 'active', lastSeenAt: hace(8 * 24 * HORA), mfaVerifiedAt: hace(HORA) }, AHORA), false);
});

test('elige la sesión reutilizable más reciente y ninguna si no hay válida', () => {
  const sesiones = [
    { id: 'vieja', status: 'active', lastSeenAt: hace(5 * HORA), mfaVerifiedAt: hace(5 * HORA) },
    { id: 'sin-mfa', status: 'active', lastSeenAt: hace(HORA) },
    { id: 'reciente', status: 'active', lastSeenAt: hace(2 * HORA), mfaVerifiedAt: hace(2 * HORA) },
  ];
  assert.equal(elegirSesionReutilizable(sesiones, AHORA), 'reciente');
  assert.equal(elegirSesionReutilizable([sesiones[1]], AHORA), null);
  assert.equal(elegirSesionReutilizable([], AHORA), null);
});

test('acepta Timestamp de Firestore (toMillis) además de Date', () => {
  const ts = (ms: number) => ({ toMillis: () => AHORA - ms });
  assert.equal(sesionSirveParaApi(
    { id: 's', status: 'active', lastSeenAt: ts(HORA), mfaVerifiedAt: ts(HORA) }, AHORA), true);
});

test('las cabeceras llevan Bearer y x-contabflow-session-id', () => {
  assert.deepEqual(cabecerasProbador('tok', 'ses-1', false), {
    Authorization: 'Bearer tok',
    'x-contabflow-session-id': 'ses-1',
  });
  assert.equal(cabecerasProbador('tok', 'ses-1', true)['Content-Type'], 'application/json');
});

test('la sesión efímera nace activa con MFA y se revoca al terminar', () => {
  const ahora = new Date(AHORA);
  const doc = documentoSesionEfimera('uid-superadmin', ahora);
  assert.equal(doc.status, 'active');
  assert.equal(doc.source, 'admin-ruta-probador');
  assert.equal(
    sesionSirveParaApi({ id: 'efimera', ...doc }, AHORA), true,
    'la efímera debe pasar session-guard + mfa-guard');
  const revocada = { ...doc, ...documentoRevocacionProbador(ahora) };
  assert.equal(revocada.status, 'revoked');
  assert.equal(sesionSirveParaApi({ id: 'efimera', ...revocada }, AHORA), false);
});
