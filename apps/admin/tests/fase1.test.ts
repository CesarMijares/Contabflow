import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterCompanies, filterTickets, isTicketStatus, planLabel, slaState, type CompanyRow, type TicketRow } from '../src/lib/fase1';
import { can } from '../src/lib/access';

const ticket = (p: Partial<TicketRow>): TicketRow => ({ id: '1', number: 'SOP-0001', subject: 'No factura', description: '', status: 'open', priority: 'high', companyId: 'c1', companyName: 'Prueba Empresarial', companyRuc: '1790012345001', moduleLabel: 'Facturación', channel: 'app', reporterFullName: 'Ana', reporterEmail: 'ana@x.ec', createdAt: null, updatedAt: null, responseStartedAt: null, resolvedAt: null, slaResponseDueAt: null, slaResolutionDueAt: null, lastReplyBy: 'client', ...p });
const company = (p: Partial<CompanyRow>): CompanyRow => ({ id: 'c1', name: 'Comercial Andina', legalName: 'Andina S.A.', ruc: '1790012345001', plan: 'pro', subscriptionStatus: 'active', status: 'active', ownerId: 'u1', ownerEmail: 'dueno@andina.ec', planExpiresAt: null, createdAt: null, isTestAccount: false, ...p });

test('filtros de tickets por estado, prioridad y búsqueda sin acentos', () => {
  const rows = [ticket({}), ticket({ id: '2', number: 'SOP-0002', status: 'closed', priority: 'low', subject: 'Consulta', moduleLabel: 'Inventario' })];
  assert.equal(filterTickets(rows, { status: 'open' }).length, 1);
  assert.equal(filterTickets(rows, { priority: 'low' })[0].number, 'SOP-0002');
  assert.equal(filterTickets(rows, { q: 'facturacion' }).length, 1);
  assert.equal(filterTickets(rows, { q: 'SOP-0002' }).length, 1);
});
test('buscador de empresas por nombre, RUC y correo', () => {
  const rows = [company({}), company({ id: 'c2', name: 'Otra', legalName: 'Otra Cía.', ruc: '0999', ownerEmail: 'x@y.ec' })];
  assert.equal(filterCompanies(rows, 'andina').length, 1);
  assert.equal(filterCompanies(rows, '1790012').length, 1);
  assert.equal(filterCompanies(rows, 'x@y').length, 1);
  assert.equal(filterCompanies(rows, '').length, 2);
});
test('SLA: cumplido, vencido y por vencer', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  assert.equal(slaState('2026-12-14T13:00:00Z', '2026-12-14T12:30:00Z', now).state, 'met');
  assert.equal(slaState('2026-12-14T11:00:00Z', null, now).state, 'overdue');
  assert.equal(slaState('2026-12-14T12:30:00Z', null, now).state, 'at_risk');
  assert.equal(slaState(null, null, now).state, 'unknown');
});
test('permisos Fase 1: lectura ve pero no responde; soporte responde', () => {
  assert.equal(can('lectura', 'soporte:view'), true);
  assert.equal(can('lectura', 'soporte:reply'), false);
  assert.equal(can('soporte', 'soporte:reply'), true);
  assert.equal(can('operaciones', 'empresas:view'), true);
  assert.equal(can('operaciones', 'soporte:reply'), false);
});
test('etiquetas y validación de estado', () => {
  assert.equal(planLabel('pro'), 'Profesional');
  assert.equal(isTicketStatus('in_progress'), true);
  assert.equal(isTicketStatus('borrado'), false);
});
