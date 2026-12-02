import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateAccess, isRenewalRoute } from '../src/lib/access-control';

const vencido = new Date(Date.now() - 864e5).toISOString();
const vigente = new Date(Date.now() + 864e5).toISOString();

describe('acceso con plan vencido', () => {
  const base = { role: 'owner', plan: 'trial', companyStatus: 'active' } as const;

  it('bloquea los módulos operativos cuando el plan venció', () => {
    const result = evaluateAccess('/dashboard', { ...base, planExpiresAt: vencido });
    assert.equal(result.allowed, false);
    assert.match(String(result.reason), /vigencia del plan expiro/);
  });

  it('deja entrar a Planes, Pago y Soporte para poder renovar', () => {
    for (const ruta of ['/pricing', '/pricing/manual-payment', '/payment-success', '/soporte']) {
      assert.equal(evaluateAccess(ruta, { ...base, planExpiresAt: vencido }).allowed, true, ruta);
    }
  });

  it('también con la suscripción pausada', () => {
    const ctx = { role: 'owner', plan: 'basic', companyStatus: 'active', subscriptionStatus: 'past_due' } as const;
    assert.equal(evaluateAccess('/clientes', ctx).allowed, false);
    assert.equal(evaluateAccess('/pricing', ctx).allowed, true);
  });

  it('sigue exigiendo el rol: un contador no entra a Planes', () => {
    const result = evaluateAccess('/pricing', { role: 'accountant', plan: 'trial', companyStatus: 'active', planExpiresAt: vencido });
    assert.equal(result.allowed, false);
  });

  it('una empresa suspendida sigue bloqueada en todo', () => {
    assert.equal(evaluateAccess('/pricing', { ...base, companyStatus: 'suspended', planExpiresAt: vencido }).allowed, false);
  });

  it('con plan vigente todo funciona como antes', () => {
    assert.equal(evaluateAccess('/dashboard', { ...base, planExpiresAt: vigente }).allowed, true);
    assert.equal(isRenewalRoute('/pricingx'), false);
  });

  it('configuración fiscal pide plan Básico, igual que su API', () => {
    const trial = evaluateAccess('/configuracion-fiscal', { ...base, planExpiresAt: vigente });
    assert.equal(trial.allowed, false);
    assert.match(String(trial.reason), /Basico/);
    assert.equal(evaluateAccess('/configuracion-fiscal', { ...base, plan: 'basic', planExpiresAt: vigente }).allowed, true);
  });
});
