import test from 'node:test';
import assert from 'node:assert/strict';
import { can } from '../src/lib/access';
import { buildUsageReport, healthOf, usageCsv, type CompanyUsage } from '../src/lib/uso';
import { companyBlobPrefixes, deletionStatus, memberPlan, validateDeletion } from '../src/lib/cuentas';

/* ---------- Permisos Uso / Cuentas canceladas ---------- */

test('permisos uso:view y cuentas:view/manage por rol', () => {
  for (const role of ['superadmin', 'soporte', 'operaciones', 'lectura'] as const) {
    assert.equal(can(role, 'uso:view'), true, role);
  }
  assert.equal(can('soporte', 'cuentas:view'), false);
  assert.equal(can('soporte', 'cuentas:manage'), false);
  assert.equal(can('lectura', 'cuentas:view'), true);
  assert.equal(can('lectura', 'cuentas:manage'), false);
  assert.equal(can('operaciones', 'cuentas:manage'), true);
  assert.equal(can('superadmin', 'cuentas:manage'), true);
  assert.equal(can(null, 'uso:view'), false);
});

/* ---------- Uso: lógica pura migrada ---------- */

const empresa = (over: Partial<CompanyUsage>): CompanyUsage => ({
  companyId: 'c1', nombre: 'Empresa Uno', plan: 'trial', pagando: false,
  createdDay: '2026-12-01', milestones: { empresa: '2026-12-01' },
  lastActiveDay: '2026-12-16', origin: null, activeDays: ['2026-12-16'],
  actionsByDay: { '2026-12-16': 3 }, ownerEmail: 'a@b.ec', ...over,
});

test('salud: dormida, en riesgo, nueva y activa', () => {
  assert.equal(healthOf(empresa({ lastActiveDay: '2026-11-20' }), '2026-12-17').estado, 'dormida');
  assert.equal(healthOf(empresa({ lastActiveDay: '2026-12-09' }), '2026-12-17').estado, 'en_riesgo');
  assert.equal(healthOf(empresa({ createdDay: '2026-12-15', lastActiveDay: '2026-12-16' }), '2026-12-17').estado, 'nueva');
  assert.equal(healthOf(empresa({ milestones: { empresa: '2026-12-01', firma: '2026-12-02' } }), '2026-12-17').estado, 'activa');
});

test('reporte de uso: KPIs, embudo y CSV sin fórmulas', () => {
  const report = buildUsageReport({
    companies: [
      empresa({}),
      empresa({ companyId: 'c2', nombre: '=SUMA(A1)', plan: 'pro', pagando: true, milestones: { empresa: '2026-12-01', pago: '2026-12-10', compras: '2026-12-05' } }),
    ],
    today: '2026-12-17', periodDays: 30, segment: 'todas', trialDays: 14,
  });
  assert.equal(report.kpis.total, 2);
  assert.equal(report.kpis.activas7, 2);
  assert.equal(report.embudo.creadas, 2);
  assert.equal(report.filas.length, 2);
  const csv = usageCsv(report.filas);
  assert.match(csv, /Empresa;Plan;Origen/);
  assert.match(csv, /'=SUMA\(A1\)/);
  const pagando = buildUsageReport({
    companies: [empresa({}), empresa({ companyId: 'c2', plan: 'pro', pagando: true })],
    today: '2026-12-17', periodDays: 30, segment: 'pagando', trialDays: 14,
  });
  assert.equal(pagando.kpis.total, 1);
});

/* ---------- Cuentas canceladas: reglas puras migradas ---------- */

const cancelada = (planExpiresAt: string) => ({ cancelacion: { estado: 'solicitada' }, planExpiresAt });

test('deletionStatus: plazo de exportación y elegibilidad', () => {
  const enPlazo = deletionStatus(cancelada('2026-12-01T12:00:00Z'), { today: '2026-12-17', companyId: 'c1' });
  assert.equal(enPlazo.eligible, false);
  assert.equal(enPlazo.exportUntil, '2026-12-31');

  const lista = deletionStatus(cancelada('2026-10-01T12:00:00Z'), { today: '2026-12-17', companyId: 'c1' });
  assert.deepEqual(
    lista.eligible && [lista.expiresOn, lista.exportUntil, lista.deleteBy, lista.overdue],
    ['2026-10-01', '2026-10-31', '2027-01-29', false],
  );

  const vencida = deletionStatus(cancelada('2026-01-01T12:00:00Z'), { today: '2026-12-17', companyId: 'c1' });
  assert.equal(vencida.eligible && vencida.overdue, true);

  assert.equal(deletionStatus({ planExpiresAt: '2026-01-01' }, { today: '2026-12-17' }).eligible, false);
  assert.equal(
    deletionStatus(cancelada('2026-01-01T12:00:00Z'), { today: '2026-12-17', companyId: 'plat', platformCompanyId: 'plat' }).eligible,
    false,
  );
});

test('memberPlan y prefijos de Blob por empresa', () => {
  assert.deepEqual(memberPlan('c1', { companyIds: ['c1'] }), { action: 'delete' });
  assert.deepEqual(memberPlan('c1', undefined), { action: 'delete' });
  assert.deepEqual(
    memberPlan('c1', { companyIds: ['c1', 'c2'], activeCompanyId: 'c1' }),
    { action: 'keep', companyIds: ['c2'], activeCompanyId: 'c2' },
  );
  assert.deepEqual(companyBlobPrefixes('c1'), ['company-assets/c1/', 'billing-proofs/c1/', 'uploads/c1/']);
});

test('validateDeletion: motivo obligatorio y confirmación con RUC', () => {
  assert.equal(validateDeletion({ reason: 'corto', confirmacion: '1790012345001' }, '1790012345001').ok, false);
  assert.equal(validateDeletion({ reason: 'plazo vencido sin exportación', confirmacion: 'otro' }, '1790012345001').ok, false);
  assert.deepEqual(
    validateDeletion({ reason: ' plazo vencido sin exportación ', confirmacion: '1790012345001' }, '1790012345001'),
    { ok: true, reason: 'plazo vencido sin exportación' },
  );
});
