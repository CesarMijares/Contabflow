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

  it('P-01: la prueba vigente accede como Profesional, también a configuración fiscal', () => {
    const trial = evaluateAccess('/configuracion-fiscal', { ...base, planExpiresAt: vigente });
    assert.equal(trial.allowed, true);
    assert.equal(trial.plan, 'trial');
    assert.equal(evaluateAccess('/tributos-sri', { ...base, plan: 'basic', planExpiresAt: vigente }).allowed, false);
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

import { hoyEcuador, problemaFechaEmision } from '../src/lib/fecha-ecuador';

describe('fecha de emisión en hora de Ecuador', () => {
  it('a las 23:34 de Ecuador sigue siendo el mismo día (en UTC ya es mañana)', () => {
    const ahora = new Date('2026-12-03T04:34:00Z'); // 2 dic, 23:34 en Ecuador
    assert.equal(ahora.toISOString().slice(0, 10), '2026-12-03');
    assert.equal(hoyEcuador(ahora), '2026-12-02');
  });

  it('rechaza fechas futuras y de más de 90 días, acepta hoy y el rango válido', () => {
    const ahora = new Date('2026-12-03T04:34:00Z');
    assert.match(String(problemaFechaEmision('2026-12-03', ahora)), /posterior a hoy en Ecuador \(2026-12-02\)/);
    assert.equal(problemaFechaEmision('2026-12-02', ahora), null);
    assert.equal(problemaFechaEmision('2026-09-03', ahora), null);
    assert.match(String(problemaFechaEmision('2026-09-02', ahora)), /más de 90 días/);
    assert.match(String(problemaFechaEmision('', ahora)), /no es válida/);
  });
});

import { fechaDeValor } from '../src/lib/fecha-ecuador';

describe('fechaDeValor: fechas guardadas de distintas formas', () => {
  it('respeta texto y fechas puras guardadas a medianoche UTC', () => {
    assert.equal(fechaDeValor('2026-12-02T10:00:00Z'), '2026-12-02');
    assert.equal(fechaDeValor(new Date('2026-12-02T00:00:00Z')), '2026-12-02');
  });

  it('usa el día de Ecuador para instantes reales (createdAt de las 23:34)', () => {
    const instante = new Date('2026-12-03T04:34:00Z');
    assert.equal(fechaDeValor(instante), '2026-12-02');
    assert.equal(fechaDeValor({ toDate: () => instante }), '2026-12-02');
    assert.equal(fechaDeValor({ seconds: instante.getTime() / 1000 }), '2026-12-02');
  });

  it('devuelve null si no hay fecha', () => {
    assert.equal(fechaDeValor(undefined), null);
    assert.equal(fechaDeValor({}), null);
  });
});
