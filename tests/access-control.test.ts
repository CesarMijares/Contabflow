import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateAccess, isRenewalRoute } from '../src/lib/access-control';
import { estadoCertificado } from '../src/app/(authed)/configuracion-fiscal/_lib/fiscal-config';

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

describe('etiqueta de estado del certificado', () => {
  const hoy = new Date('2026-12-02T12:00:00Z');
  const base = {
    tipo_firma: 'archivo' as const,
    ambiente: 'pruebas' as const,
    certificado_pathname: 'company-assets/e1/certificado/1-f.p12',
    certificado_password_configurada: true,
    certificado_verificado_at: '2026-12-02T07:00:00Z',
    certificado_verificado_para: 'company-assets/e1/certificado/1-f.p12',
    fecha_vigencia: '2027-06-30',
  };

  it('sin archivo no muestra etiqueta', () => {
    assert.equal(estadoCertificado({ tipo_firma: 'archivo', ambiente: 'pruebas' }, hoy).estado, 'sin-certificado');
  });

  it('verificado con fecha de vencimiento', () => {
    const e = estadoCertificado(base, hoy);
    assert.equal(e.estado, 'verificado');
    assert.match('texto' in e ? e.texto : '', /Verificado ✓ · vence el 2027-06-30/);
  });

  it('archivo nuevo sin verificar aunque haya fecha vieja', () => {
    const e = estadoCertificado({ ...base, certificado_pathname: 'company-assets/e1/certificado/2-otro.p12' }, hoy);
    assert.equal(e.estado, 'sin-verificar');
  });

  it('sin contraseña guardada no cuenta como verificado', () => {
    assert.equal(estadoCertificado({ ...base, certificado_password_configurada: false }, hoy).estado, 'sin-verificar');
  });

  it('avisa cuando faltan 30 días o menos y cuando venció', () => {
    assert.equal(estadoCertificado({ ...base, fecha_vigencia: '2026-12-20' }, hoy).estado, 'por-vencer');
    assert.equal(estadoCertificado({ ...base, fecha_vigencia: '2026-11-30' }, hoy).estado, 'vencido');
  });
});
