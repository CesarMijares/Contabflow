import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateSri, canRetrySri, certStatus, classifySriState, filterSri,
  impersonationActive, impersonationExpiry, validateReason, validateSriAction,
  type SriDocRow,
} from '../src/lib/fase3';
import { can } from '../src/lib/access';

const now = new Date('2026-12-16T12:00:00Z');
const doc = (p: Partial<SriDocRow>): SriDocRow => ({
  companyId: 'x', collection: 'facturas', id: 'd1', numero: '001-001-000000001',
  fechaEmision: '2026-12-15T00:00:00Z', total: 100, estadoSRI: 'RECHAZADO',
  clase: 'rechazado', clienteNombre: 'Cliente', requiereRevision: false,
  intentos: 0, proximoReintento: null, ...p,
});

test('clasificación de estados SRI reales', () => {
  assert.equal(classifySriState('AUTORIZADO'), 'autorizado');
  assert.equal(classifySriState('RECHAZADO'), 'rechazado');
  assert.equal(classifySriState('DEVUELTA'), 'rechazado');
  assert.equal(classifySriState('PENDIENTE'), 'pendiente');
  assert.equal(classifySriState('EN PROCESO'), 'pendiente');
  assert.equal(classifySriState('SIN_CONEXION'), 'pendiente');
  assert.equal(classifySriState('NO APLICA'), 'no_aplica');
  assert.equal(classifySriState('No enviado'), 'sin_enviar');
  assert.equal(classifySriState(''), 'sin_enviar');
  assert.equal(classifySriState('ERROR_FIRMA'), 'error');
});

test('solo estados transitorios se reintentan vía la cola existente', () => {
  assert.equal(canRetrySri('PENDIENTE'), true);
  assert.equal(canRetrySri('RECIBIDA'), true);
  assert.equal(canRetrySri('RECHAZADO'), false);
  assert.equal(canRetrySri('AUTORIZADO'), false);
});

test('estado del certificado según perfil_firma', () => {
  assert.equal(certStatus(null, now), 'sin_certificado');
  assert.equal(certStatus({}, now), 'sin_certificado');
  assert.equal(certStatus({ certificado_pathname: 'firestore' }, now), 'sin_verificar');
  assert.equal(certStatus({ certificado_pathname: 'firestore', fecha_vigencia: '2026-12-01' }, now), 'vencido');
  assert.equal(certStatus({ certificado_pathname: 'firestore', fecha_vigencia: '2027-01-05' }, now), 'por_vencer');
  assert.equal(certStatus({ certificado_pathname: 'firestore', fecha_vigencia: '2027-12-01' }, now), 'vigente');
});

test('agregación por empresa y filtros', () => {
  const companies = [
    { id: 'x', name: 'Prueba Empresarial', ruc: '1790012345001', plan: 'pro', isTestAccount: true },
    { id: 'y', name: 'Otra SA', ruc: '1790099999001', plan: 'basic', isTestAccount: false },
  ];
  const certs = new Map([['x', { status: 'por_vencer' as const, vigencia: '2027-01-05', nombre: 'cert.p12' }]]);
  const docs = [
    doc({}), doc({ id: 'd2', estadoSRI: 'PENDIENTE', clase: 'pendiente', requiereRevision: true }),
    doc({ id: 'd3', estadoSRI: 'AUTORIZADO', clase: 'autorizado' }),
    doc({ id: 'd4', companyId: 'y', estadoSRI: 'ERROR', clase: 'error' }),
  ];
  const rows = aggregateSri(companies, certs, docs);
  const x = rows.find((r) => r.companyId === 'x')!;
  assert.equal(x.rechazados, 1);
  assert.equal(x.pendientes, 1);
  assert.equal(x.requiereRevision, 1);
  assert.equal(x.totalProblemas, 2);
  assert.equal(x.cert, 'por_vencer');
  assert.equal(rows.find((r) => r.companyId === 'y')!.cert, 'sin_certificado');
  assert.equal(filterSri(rows, 'prueba', '').length, 1);
  assert.equal(filterSri(rows, '', 'sin_certificado').length, 1);
  assert.equal(filterSri(rows, '', 'cert_alerta').length, 1);
  assert.equal(filterSri(rows, '', 'recurrentes').length, 0);
});

test('motivo obligatorio y validación de acción SRI', () => {
  assert.equal(validateReason('corto').ok, false);
  assert.equal(validateReason('ticket SOP-0001 del cliente').ok, true);
  assert.equal(validateSriAction({ action: 'reintentar', collection: 'facturas', docId: 'd1', reason: 'x' }).ok, false);
  assert.equal(validateSriAction({ action: 'borrar', collection: 'facturas', docId: 'd1', reason: 'motivo válido aquí' }).ok, false);
  assert.equal(validateSriAction({ action: 'reintentar', collection: 'otra', docId: 'd1', reason: 'motivo válido aquí' }).ok, false);
  const ok = validateSriAction({ action: 'solicitar_revision', collection: 'retenciones', docId: 'd9', reason: 'cliente reporta rechazo' });
  assert.equal(ok.ok, true);
});

test('impersonación: 30 minutos, mismo usuario y empresa, no terminada', () => {
  const exp = impersonationExpiry(now);
  assert.equal(exp.getTime() - now.getTime(), 30 * 60_000);
  const session = { uid: 'u1', companyId: 'x', expiresAt: exp.toISOString(), endedAt: null };
  assert.equal(impersonationActive(session, 'u1', 'x', now), true);
  assert.equal(impersonationActive(session, 'u2', 'x', now), false);
  assert.equal(impersonationActive(session, 'u1', 'y', now), false);
  assert.equal(impersonationActive({ ...session, endedAt: now.toISOString() }, 'u1', 'x', now), false);
  assert.equal(impersonationActive(session, 'u1', 'x', new Date(now.getTime() + 31 * 60_000)), false);
});

test('permisos Fase 3 por rol', () => {
  assert.equal(can('superadmin', 'sri:retry'), true);
  assert.equal(can('superadmin', 'impersonacion:use'), true);
  assert.equal(can('operaciones', 'sri:view'), true);
  assert.equal(can('operaciones', 'sri:retry'), true);
  assert.equal(can('operaciones', 'impersonacion:use'), true);
  assert.equal(can('soporte', 'sri:view'), true);
  assert.equal(can('soporte', 'sri:retry'), false);
  assert.equal(can('soporte', 'impersonacion:use'), true);
  assert.equal(can('lectura', 'sri:view'), true);
  assert.equal(can('lectura', 'sri:retry'), false);
  assert.equal(can('lectura', 'impersonacion:use'), false);
});
