import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveCompanyCreationPlan } from '../src/lib/company-creation-plan';

const NOW = new Date('2026-12-26T12:00:00Z');
const inDays = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);

test('primera empresa sin plan: prueba fresca de 14 días', () => {
  const decision = resolveCompanyCreationPlan({}, 0, NOW);
  assert.deepEqual(decision, { ok: true, plan: 'trial' });
});

test('dueño con plan pagado vigente hereda plan y mismo vencimiento', () => {
  const expiry = inDays(20);
  const decision = resolveCompanyCreationPlan(
    { plan: 'pro', planExpiresAt: expiry },
    2,
    NOW
  );
  assert.equal(decision.ok, true);
  if (decision.ok) {
    assert.equal(decision.plan, 'pro');
    assert.equal(decision.planExpiresAt?.getTime(), expiry.getTime());
  }
});

test('basic con 3 empresas propias alcanza el límite', () => {
  const decision = resolveCompanyCreationPlan(
    { plan: 'basic', planExpiresAt: inDays(10) },
    3,
    NOW
  );
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.code, 'PLAN_COMPANY_LIMIT');
});

test('pro no tiene límite de empresas', () => {
  const decision = resolveCompanyCreationPlan(
    { plan: 'pro', planExpiresAt: inDays(10) },
    25,
    NOW
  );
  assert.equal(decision.ok, true);
});

test('empresa adicional en prueba hereda el vencimiento, no renueva la prueba', () => {
  const expiry = inDays(5);
  const decision = resolveCompanyCreationPlan(
    { plan: 'trial', planExpiresAt: expiry },
    1,
    NOW
  );
  assert.equal(decision.ok, true);
  if (decision.ok) {
    assert.equal(decision.plan, 'trial');
    assert.equal(decision.planExpiresAt?.getTime(), expiry.getTime());
  }
});

test('prueba vencida con empresas creadas: no crea otra hasta elegir plan', () => {
  const decision = resolveCompanyCreationPlan(
    { plan: 'trial', planExpiresAt: inDays(-1) },
    1,
    NOW
  );
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.code, 'PLAN_EXPIRED');
});

test('plan pagado vencido: no crea otra empresa hasta renovar', () => {
  const decision = resolveCompanyCreationPlan(
    { plan: 'enterprise', planExpiresAt: inDays(-2) },
    4,
    NOW
  );
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.code, 'PLAN_EXPIRED');
});

test('la ruta de creación ya no acepta el plan del cliente', () => {
  const route = readFileSync('src/app/api/company/create/route.ts', 'utf8');
  assert.doesNotMatch(route, /plan:\s*companyData\.plan/);
  assert.match(route, /resolveCompanyCreationPlan/);
});
