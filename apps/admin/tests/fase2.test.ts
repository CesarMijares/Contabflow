import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMrr, trialsExpiring, overdueCompanies, validateBillingAction, planWindow, filterBilling, type BillingCompany } from '../src/lib/fase2';
import { can } from '../src/lib/access';

const now = new Date('2026-12-14T12:00:00Z');
const co = (p: Partial<BillingCompany>): BillingCompany => ({
  id: 'x', name: 'X', legalName: '', ruc: '', plan: 'basic', subscriptionStatus: 'active', status: 'active',
  ownerId: 'u', ownerEmail: '', planExpiresAt: '2027-01-13T12:00:00Z', createdAt: null, isTestAccount: false,
  billingSource: 'manual', planActivatedAt: null, courtesyUntil: null, lastPaymentAt: null, lastPaymentAmount: null, lastPaymentSource: '', ...p,
});
test('MRR solo planes pagos activos vigentes, sin prueba ni cortesía', () => {
  const cs = [co({}), co({ plan: 'pro' }), co({ plan: 'trial', subscriptionStatus: 'trialing' }),
    co({ isTestAccount: true }), co({ courtesyUntil: '2027-01-01T00:00:00Z' }),
    co({ planExpiresAt: '2026-12-01T00:00:00Z' }), co({ subscriptionStatus: 'past_due' })];
  const m = computeMrr(cs, now);
  assert.equal(m.total, 69.98); assert.equal(m.payingCompanies, 2);
});
test('trials por vencer en 7 días y vencidos', () => {
  const cs = [co({ plan: 'trial', subscriptionStatus: 'trialing', planExpiresAt: '2026-12-18T12:00:00Z' }),
    co({ plan: 'trial', subscriptionStatus: 'trialing', planExpiresAt: '2026-12-28T12:00:00Z' }),
    co({ subscriptionStatus: 'past_due' }), co({ planExpiresAt: '2026-12-01T00:00:00Z' })];
  assert.equal(trialsExpiring(cs, 7, now).length, 1);
  assert.equal(overdueCompanies(cs, now).length, 2);
});
test('ninguna acción sin motivo; reembolso y días validados', () => {
  assert.equal(validateBillingAction({ action: 'change_plan', plan: 'pro', reason: '' }).ok, false);
  assert.equal(validateBillingAction({ action: 'refund', amount: 0, reason: 'motivo suficiente' }).ok, false);
  assert.equal(validateBillingAction({ action: 'extend_trial', days: 200, reason: 'motivo suficiente' }).ok, false);
  assert.equal(validateBillingAction({ action: 'courtesy', plan: 'trial', days: 30, reason: 'motivo suficiente' }).ok, false);
  assert.equal(validateBillingAction({ action: 'refund', amount: 19.99, reason: 'cobro duplicado verificado' }).ok, true);
});
test('ventana de plan suma días si es el mismo plan vigente', () => {
  const w = planWindow('basic', { plan: 'basic', planExpiresAt: '2026-12-24T12:00:00Z' }, now);
  assert.equal(w.stacked, true); assert.equal(w.expiresAt.toISOString().slice(0, 10), '2027-01-23');
  const w2 = planWindow('pro', { plan: 'basic', planExpiresAt: '2026-12-24T12:00:00Z' }, now);
  assert.equal(w2.stacked, false);
});
test('permisos billing por rol y filtro vencidas', () => {
  assert.equal(can('operaciones', 'billing:write'), true);
  assert.equal(can('superadmin', 'billing:write'), true);
  assert.equal(can('lectura', 'billing:view'), true);
  assert.equal(can('lectura', 'billing:write'), false);
  assert.equal(can('soporte', 'billing:view'), false);
  assert.equal(filterBilling([co({ subscriptionStatus: 'past_due' }), co({})], { status: 'overdue' }, now).length, 1);
});
