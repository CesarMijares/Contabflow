import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveStatus, filterLegal, hashToken, paidWithoutContract, renderAddendum, renderContract,
  sha256, tokenExpired, validateAcceptance, validateLegalAction, type LegalDoc,
} from '../src/lib/legal';
import { can } from '../src/lib/access';
import type { CompanyRow } from '../src/lib/fase1';

const now = new Date('2026-12-14T12:00:00Z');
const co = (p: Partial<CompanyRow>): CompanyRow => ({
  id: 'x', name: 'Prueba Empresarial', legalName: 'Prueba SA', ruc: '1790012345001', plan: 'pro',
  subscriptionStatus: 'active', status: 'active', ownerId: 'u', ownerEmail: 'dueno@empresa.ec',
  planExpiresAt: '2027-01-13T12:00:00Z', createdAt: null, isTestAccount: false, ...p,
});
const doc = (p: Partial<LegalDoc>): LegalDoc => ({
  id: 'd', companyId: 'x', companyName: 'Prueba SA', kind: 'contract', parentContractId: '',
  title: 'Contrato', reason: '', status: 'accepted', plan: 'pro', price: 49.99,
  templateVersion: 'contrato-servicios-v1', text: 'texto', hash: sha256('texto'),
  startsAt: '2026-12-14T12:00:00Z', endsAt: '2027-06-14T12:00:00Z', sentAt: null, sentTo: '',
  emailStatus: '', createdAt: null, updatedAt: null, createdByEmail: '', acceptance: null, ...p,
});

test('plantilla v1 incluye partes, plan, precio, vigencia y anexo LOPDP; hash estable', () => {
  const text = renderContract({ company: co({}), startsAt: now, endsAt: new Date('2027-01-13T12:00:00Z') });
  assert.match(text, /César Enrique Mijares Guevara/);
  assert.match(text, /iatalenthub/);
  assert.match(text, /Prueba SA/);
  assert.match(text, /1790012345001/);
  assert.match(text, /49\.99/);
  assert.match(text, /LOPDP/);
  assert.equal(sha256(text), sha256(text));
  assert.notEqual(sha256(text), sha256(text + ' '));
  assert.match(renderAddendum({ companyName: 'Prueba SA', title: 'Upgrade', body: 'x'.repeat(30), reason: 'acuerdo comercial' }), /ADENDA/);
});

test('estados derivados: sin contrato, por vencer, vencido', () => {
  assert.equal(deriveStatus(null, now), 'sin_contrato');
  assert.equal(deriveStatus(doc({}), now), 'accepted');
  assert.equal(deriveStatus(doc({ endsAt: '2027-01-05T12:00:00Z' }), now), 'por_vencer');
  assert.equal(deriveStatus(doc({ endsAt: '2026-12-01T12:00:00Z' }), now), 'vencido');
  assert.equal(deriveStatus(doc({ status: 'sent' }), now), 'sent');
});

test('alerta: paga activa sin contrato aceptado; prueba y trial no alertan', () => {
  assert.equal(paidWithoutContract(co({}), 'sin_contrato', now), true);
  assert.equal(paidWithoutContract(co({}), 'accepted', now), false);
  assert.equal(paidWithoutContract(co({ isTestAccount: true }), 'sin_contrato', now), false);
  assert.equal(paidWithoutContract(co({ plan: 'trial', subscriptionStatus: 'trialing' }), 'sin_contrato', now), false);
  assert.equal(paidWithoutContract(co({ subscriptionStatus: 'past_due' }), 'draft', now), false);
});

test('token hasheado y expiración', () => {
  assert.notEqual(hashToken('abc'), 'abc');
  assert.equal(hashToken('abc'), hashToken('abc'));
  assert.equal(tokenExpired('2026-12-20T12:00:00Z', now), false);
  assert.equal(tokenExpired('2026-12-10T12:00:00Z', now), true);
  assert.equal(tokenExpired(null, now), true);
});

test('validaciones: motivo, aceptación asistida, adenda y aceptación pública', () => {
  assert.equal(validateLegalAction({ action: 'void', contractId: 'd', reason: '' }).ok, false);
  assert.equal(validateLegalAction({ action: 'manual_accept', contractId: 'd', name: 'Ana', email: 'a@b.ec', channel: '' }).ok, false);
  assert.equal(validateLegalAction({ action: 'manual_accept', contractId: 'd', name: 'Ana Paz', email: 'a@b.ec', channel: 'correo' }).ok, true);
  assert.equal(validateLegalAction({ action: 'addendum', title: 'Upgrade', body: 'corto', reason: 'motivo suficiente' }).ok, false);
  assert.equal(validateLegalAction({ action: 'addendum', title: 'Upgrade', body: 'x'.repeat(30), reason: 'motivo suficiente' }).ok, true);
  assert.equal(validateAcceptance({ name: 'Ana Paz', email: 'a@b.ec', accepted: false }).ok, false);
  assert.equal(validateAcceptance({ name: 'Ana Paz', email: 'a@b.ec', accepted: true }).ok, true);
});

test('permisos legal por rol y filtro de alertas', () => {
  assert.equal(can('superadmin', 'legal:manage'), true);
  assert.equal(can('operaciones', 'legal:manage'), true);
  assert.equal(can('lectura', 'legal:view'), true);
  assert.equal(can('lectura', 'legal:manage'), false);
  assert.equal(can('soporte', 'legal:view'), false);
  const rows = [
    { company: co({}), contract: null, status: 'sin_contrato' as const, alert: true },
    { company: co({ id: 'y', name: 'Otra' }), contract: doc({}), status: 'accepted' as const, alert: false },
  ];
  assert.equal(filterLegal(rows, { status: 'alert' }).length, 1);
  assert.equal(filterLegal(rows, { q: 'otra' }).length, 1);
});
