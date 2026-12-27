import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  effectivePlanForModules,
  isModuleActive,
  moduleForRoute,
  moduleState,
  MODULE_CATALOG,
  normalizeCompanyRole,
  PLAN_CATALOG,
  ROLE_CATALOG,
  roleSatisfiesApiList,
} from '../src/lib/plan-matrix';
import { evaluateAccess, hasRequiredPlan, normalizeRole } from '../src/lib/access-control';
import { PLAN_COMPANY_LIMITS } from '../src/lib/company-creation-plan';

const VIGENTE = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const VENCIDO = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

test('catálogo consistente: precios, usuarios y empresas por plan', () => {
  assert.equal(PLAN_CATALOG.trial.monthlyPrice, 0);
  assert.equal(PLAN_CATALOG.trial.validityDays, 14);
  assert.equal(PLAN_CATALOG.basic.monthlyPrice, 19.99);
  assert.equal(PLAN_CATALOG.pro.monthlyPrice, 49.99);
  assert.equal(PLAN_CATALOG.enterprise.monthlyPrice, 99.99);
  assert.deepEqual(
    [PLAN_CATALOG.trial.userLimit, PLAN_CATALOG.basic.userLimit, PLAN_CATALOG.pro.userLimit, PLAN_CATALOG.enterprise.userLimit],
    [2, 2, 5, 15]
  );
  assert.deepEqual(
    [PLAN_CATALOG.trial.companyLimit, PLAN_CATALOG.basic.companyLimit, PLAN_CATALOG.pro.companyLimit, PLAN_CATALOG.enterprise.companyLimit],
    [3, 3, null, null]
  );
  // Los límites operativos salen de la misma matriz.
  assert.equal(PLAN_COMPANY_LIMITS.basic, 3);
  assert.equal(PLAN_COMPANY_LIMITS.pro, null);
});

test('P-01: la prueba vigente accede como Profesional, límites intactos', () => {
  assert.equal(effectivePlanForModules('trial'), 'pro');
  assert.equal(hasRequiredPlan('trial', 'pro'), true);
  assert.equal(hasRequiredPlan('trial', 'enterprise'), false);
  assert.equal(hasRequiredPlan('basic', 'pro'), false);
  for (const ruta of ['/facturacion', '/inventario', '/tributos-sri', '/nomina', '/produccion', '/conciliacion']) {
    const acceso = evaluateAccess(ruta, { role: 'owner', plan: 'trial', planExpiresAt: VIGENTE });
    assert.equal(acceso.allowed, true, `${ruta} debería abrir en trial vigente`);
    assert.equal(acceso.plan, 'trial', 'el plan guardado sigue siendo trial');
  }
  // Al vencer, la prueba se bloquea igual que antes.
  const vencida = evaluateAccess('/facturacion', { role: 'owner', plan: 'trial', planExpiresAt: VENCIDO });
  assert.equal(vencida.allowed, false);
  // Básico no entra a tributos.
  const basico = evaluateAccess('/tributos-sri', { role: 'accountant', plan: 'basic', planExpiresAt: VIGENTE });
  assert.equal(basico.allowed, false);
});

test('P-02: integraciones_api es exclusivo Empresarial', () => {
  assert.equal(isModuleActive('pro', 'integraciones_api'), false);
  assert.equal(isModuleActive('trial', 'integraciones_api'), false);
  assert.equal(isModuleActive('enterprise', 'integraciones_api'), true);
});

test('overrides apagan lo incluido y encienden por cortesía', () => {
  assert.equal(moduleState('pro', 'nomina', { nomina: false }), 'apagado');
  assert.equal(isModuleActive('pro', 'nomina', { nomina: false }), false);
  assert.equal(moduleState('basic', 'tributos_sri', { tributos_sri: true }), 'cortesia');
  assert.equal(isModuleActive('basic', 'tributos_sri', { tributos_sri: true }), true);
  assert.equal(moduleState('basic', 'tributos_sri'), 'no_incluido');
  assert.equal(moduleState('basic', 'operacion_comercial'), 'incluido');

  const apagado = evaluateAccess('/nomina', {
    role: 'owner', plan: 'pro', planExpiresAt: VIGENTE, moduleOverrides: { nomina: false },
  });
  assert.equal(apagado.allowed, false);
  const cortesia = evaluateAccess('/tributos-sri', {
    role: 'accountant', plan: 'basic', planExpiresAt: VIGENTE, moduleOverrides: { tributos_sri: true },
  });
  assert.equal(cortesia.allowed, true);
});

test('roles nuevos normalizan con alias y nunca owner por invitación', () => {
  assert.equal(normalizeCompanyRole('auxiliar'), 'auxiliar_contable');
  assert.equal(normalizeCompanyRole('auxiliar_contable'), 'auxiliar_contable');
  assert.equal(normalizeCompanyRole('vendedor'), 'vendedor');
  assert.equal(normalizeCompanyRole('contador'), 'accountant');
  assert.equal(normalizeRole('auxiliar'), 'auxiliar_contable');
  assert.equal(ROLE_CATALOG.owner.invitable, false);
  for (const rol of ['admin', 'accountant', 'auxiliar_contable', 'vendedor'] as const) {
    assert.equal(ROLE_CATALOG[rol].invitable, true);
  }
});

test('auxiliar opera sin tributos ni administración; vendedor solo vende', () => {
  const ctx = { plan: 'pro', planExpiresAt: VIGENTE };
  for (const ruta of ['/libro-diario', '/compras', '/tesoreria', '/facturacion']) {
    assert.equal(evaluateAccess(ruta, { ...ctx, role: 'auxiliar_contable' }).allowed, true, ruta);
  }
  for (const ruta of ['/tributos-sri', '/nomina', '/produccion', '/conciliacion', '/auditoria', '/seguridad', '/usuarios-roles', '/empresas', '/settings']) {
    assert.equal(evaluateAccess(ruta, { ...ctx, role: 'auxiliar_contable' }).allowed, false, ruta);
  }
  for (const ruta of ['/dashboard', '/clientes', '/facturacion', '/facturacion-fisica', '/inventario', '/ruta']) {
    assert.equal(evaluateAccess(ruta, { ...ctx, role: 'vendedor' }).allowed, true, ruta);
  }
  for (const ruta of ['/libro-diario', '/tributos-sri', '/compras', '/tesoreria', '/usuarios-roles', '/settings']) {
    assert.equal(evaluateAccess(ruta, { ...ctx, role: 'vendedor' }).allowed, false, ruta);
  }
});

test('cada ruta del catálogo resuelve a su módulo', () => {
  assert.equal(moduleForRoute('/configuracion-fiscal/asistente'), 'asistente_tributario');
  assert.equal(moduleForRoute('/configuracion-fiscal'), 'operacion_comercial');
  assert.equal(moduleForRoute('/tributos-sri/form104'), 'tributos_sri');
  assert.equal(moduleForRoute('/ruta'), 'ruta_ventas');
  const ids = new Set(MODULE_CATALOG.map((m) => m.id));
  assert.equal(ids.size, MODULE_CATALOG.length);
});

test('roles nuevos satisfacen listas API antiguas según su alcance', () => {
  const old = ['owner', 'admin', 'accountant', 'contador'];
  assert.equal(roleSatisfiesApiList('auxiliar_contable', old, 'Tu rol no permite crear clientes.'), true);
  assert.equal(roleSatisfiesApiList('auxiliar_contable', old, 'Tu rol no permite declarar tributos.'), false);
  assert.equal(roleSatisfiesApiList('auxiliar_contable', old, 'Tu rol no permite gestionar nómina.'), false);
  assert.equal(roleSatisfiesApiList('vendedor', old, 'Tu rol no permite facturar.'), true);
  assert.equal(roleSatisfiesApiList('vendedor', old, 'Tu rol no permite registrar asientos.'), false);
  assert.equal(roleSatisfiesApiList('vendedor', ['owner', 'admin'], 'Tu rol no permite facturar.'), false);
});
