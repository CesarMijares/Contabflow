/** Borrado de cuentas canceladas (ítem 63): plazos y miembros. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyBlobPrefixes, deletionStatus, memberPlan } from '../src/lib/account-deletion';

const cancelada = (planExpiresAt: string) => ({ planExpiresAt, cancelacion: { estado: 'solicitada' } });

test('solo cuentas canceladas y con el plazo de exportación vencido', () => {
  assert.equal(deletionStatus({ planExpiresAt: '2026-01-01T12:00:00Z' }, { today: '2026-12-10' }).eligible, false, 'vencida sin cancelar: se conserva');
  const dentro = deletionStatus(cancelada('2026-11-15T12:00:00Z'), { today: '2026-12-10' });
  assert.equal(dentro.eligible, false);
  assert.equal(dentro.exportUntil, '2026-12-15');
  assert.equal(deletionStatus(cancelada('2026-11-15T12:00:00Z'), { today: '2026-12-15' }).eligible, false, 'el último día todavía puede exportar');
  const lista = deletionStatus(cancelada('2026-11-15T12:00:00Z'), { today: '2026-12-16' });
  assert.deepEqual(lista, { eligible: true, expiresOn: '2026-11-15', exportUntil: '2026-12-15', deleteBy: '2027-03-15', overdue: false });
  assert.equal((deletionStatus(cancelada('2026-11-15T12:00:00Z'), { today: '2027-03-16' }) as any).overdue, true);
});

test('la empresa emisora de la plataforma nunca se borra', () => {
  const s = deletionStatus(cancelada('2025-01-01T12:00:00Z'), { today: '2026-12-10', companyId: 'plat', platformCompanyId: 'plat' });
  assert.equal(s.eligible, false);
});

test('miembros: se borra quien no tiene otra empresa; los demás cambian de empresa activa', () => {
  assert.deepEqual(memberPlan('e1', { companyIds: ['e1'] }), { action: 'delete' });
  assert.deepEqual(memberPlan('e1', undefined), { action: 'delete' });
  assert.deepEqual(memberPlan('e1', { companyIds: ['e1', 'e2'], activeCompanyId: 'e1' }), { action: 'keep', companyIds: ['e2'], activeCompanyId: 'e2' });
  assert.deepEqual(memberPlan('e1', { companyIds: ['e1', 'e2', 'e3'], activeCompanyId: 'e3' }), { action: 'keep', companyIds: ['e2', 'e3'], activeCompanyId: 'e3' });
});

test('prefijos de Blob con barra final: e1 no alcanza a e10', () => {
  assert.ok(companyBlobPrefixes('e1').every((p) => p.endsWith('/e1/')));
  assert.ok(!'company-assets/e10/x.pdf'.startsWith(companyBlobPrefixes('e1')[0]));
});
