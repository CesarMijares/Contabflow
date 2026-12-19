import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIT_GENESIS_HASH, alertSummary, alertsDigestText, auditHash, buildAlerts,
  filterAudit, verifyAuditChain, type AuditRecord,
} from '../src/lib/fase4';
import { can, INTERNAL_PERMISSIONS, INTERNAL_ROLES, permissionsForRole } from '../src/lib/access';
import { validateReason, validateSriAction, impersonationActive, aggregateSri, type SriDocRow } from '../src/lib/fase3';
import { validateBillingAction, filterBilling, type BillingCompany } from '../src/lib/fase2';
import { validateLegalAction, filterLegal, type LegalRow } from '../src/lib/legal';
import type { CompanyRow } from '../src/lib/fase1';

/* ---------- Cadena de auditoría ---------- */

function chained(n: number): AuditRecord[] {
  const out: AuditRecord[] = [];
  let prev = AUDIT_GENESIS_HASH;
  for (let i = 1; i <= n; i += 1) {
    const base: Omit<AuditRecord, 'hash'> = {
      id: `log-${i}`, seq: i, action: 'billing_action', result: 'success',
      uid: 'u1', email: 'ops@iatalenthub.com', role: 'operaciones',
      reason: `motivo ${i}`, target: 'empresa-x', ip: '10.0.0.1', userAgent: 'test',
      createdAt: `2026-12-16T00:0${i}:00.000Z`, source: 'apps/admin', prevHash: prev,
    };
    const hash = auditHash(base);
    out.push({ ...base, hash });
    prev = hash;
  }
  return out;
}

const legacy = (id: string, at: string): AuditRecord => ({
  id, seq: null, action: 'login', result: 'success', uid: 'u0', email: 'jefe@iatalenthub.com',
  role: 'superadmin', reason: null, target: null, ip: null, userAgent: null,
  createdAt: at, source: 'apps/admin', prevHash: null, hash: null,
});

test('cadena íntegra verifica ok y legado no es error', () => {
  const records = [legacy('old-1', '2026-12-14T00:00:00.000Z'), ...chained(3)];
  const { records: verified, summary } = verifyAuditChain(records);
  assert.equal(summary.intact, true);
  assert.equal(summary.ok, 3);
  assert.equal(summary.legacy, 1);
  assert.equal(verified[0].chain, 'legado');
  assert.equal(summary.headSeq, 3);
});

test('registro alterado se detecta por hash', () => {
  const records = chained(3);
  records[1] = { ...records[1], reason: 'motivo cambiado a mano' };
  const { records: verified, summary } = verifyAuditChain(records);
  assert.equal(verified[1].chain, 'alterado');
  assert.equal(summary.intact, false);
  assert.equal(summary.altered, 1);
});

test('registro borrado rompe el enlace del siguiente', () => {
  const records = chained(4).filter((r) => r.seq !== 2);
  const { records: verified, summary } = verifyAuditChain(records);
  assert.equal(verified.find((r) => r.seq === 3)?.chain, 'roto');
  assert.equal(summary.broken, 1);
  assert.equal(summary.intact, false);
});

test('ventana parcial: primer encadenado sin génesis es ancla, no error', () => {
  const records = chained(5).slice(2);
  const { summary } = verifyAuditChain(records);
  assert.equal(summary.intact, true);
  assert.equal(summary.ok, 3);
});

test('filtros de auditoría por actor, acción, resultado, empresa y fecha', () => {
  const { records } = verifyAuditChain([legacy('old-1', '2026-12-14T00:00:00.000Z'), ...chained(3)]);
  assert.equal(filterAudit(records, { action: 'login' }).length, 1);
  assert.equal(filterAudit(records, { result: 'denied' }).length, 0);
  assert.equal(filterAudit(records, { target: 'empresa-x' }).length, 3);
  assert.equal(filterAudit(records, { target: 'empresa-y' }).length, 0);
  assert.equal(filterAudit(records, { q: 'ops@' }).length, 3);
  assert.equal(filterAudit(records, { from: '2026-12-16', to: '2026-12-16' }).length, 3);
  assert.equal(filterAudit(records, { from: '2026-12-17' }).length, 0);
});

/* ---------- Alertas ---------- */

const zero = {
  ticketsSlaOverdue: 0, ticketsUnanswered: 0, trialsExpiring: 0, overdueCharges: 0,
  paidWithoutContract: 0, contractsExpiring: 0, sriRejected: 0, sriRecurrentCompanies: 0,
  sriPending: 0, certsExpired: 0, certsExpiring: 0, deniedRecent: 0, activeImpersonations: 0,
};

test('sin problemas no hay alertas y el resumen lo dice', () => {
  const alerts = buildAlerts(zero);
  assert.equal(alerts.length, 0);
  assert.match(alertsDigestText(alerts, '16 dic 2026'), /sin alertas/);
});

test('alertas ordenadas por severidad y solo con conteo positivo', () => {
  const alerts = buildAlerts({ ...zero, trialsExpiring: 5, ticketsSlaOverdue: 2, sriRejected: 9, activeImpersonations: 1 });
  assert.deepEqual(alerts.map((a) => a.id), ['sla-vencido', 'sri-rechazados', 'trials-por-vencer', 'impersonaciones']);
  const s = alertSummary(alerts);
  assert.deepEqual([s.critica, s.alta, s.media, s.info], [1, 1, 1, 1]);
  assert.match(alertsDigestText(alerts, '16 dic 2026'), /SLA de respuesta vencido: 2/);
});

/* ---------- Matriz completa de permisos ---------- */

test('matriz de permisos por rol (todas las fases)', () => {
  const expected: Record<string, string[]> = {
    superadmin: [...INTERNAL_PERMISSIONS],
    soporte: ['panel:view', 'empresas:view', 'soporte:view', 'soporte:reply', 'sri:view', 'impersonacion:use', 'uso:view'],
    operaciones: ['panel:view', 'empresas:view', 'billing:view', 'billing:write', 'legal:view', 'legal:manage', 'sri:view', 'sri:retry', 'impersonacion:use', 'auditoria:view', 'uso:view', 'cuentas:view', 'cuentas:manage'],
    lectura: ['panel:view', 'empresas:view', 'soporte:view', 'billing:view', 'legal:view', 'sri:view', 'auditoria:view', 'uso:view', 'cuentas:view'],
  };
  for (const role of INTERNAL_ROLES) {
    assert.deepEqual([...permissionsForRole(role)].sort(), [...expected[role]].sort(), role);
    for (const perm of INTERNAL_PERMISSIONS) {
      assert.equal(can(role, perm), expected[role].includes(perm), `${role} ${perm}`);
    }
  }
  // Invariantes de seguridad entre fases:
  assert.equal(can('soporte', 'auditoria:view'), false);
  assert.equal(can('lectura', 'impersonacion:use'), false);
  assert.equal(can('lectura', 'billing:write'), false);
  assert.equal(can('soporte', 'sri:retry'), false);
  assert.equal(can('soporte', 'cuentas:view'), false);
  assert.equal(can('lectura', 'cuentas:manage'), false);
  assert.equal(can(null, 'auditoria:view'), false);
});

/* ---------- Motivo obligatorio en acciones sensibles ---------- */

test('toda acción sensible exige motivo de 8+ caracteres', () => {
  assert.equal(validateReason('').ok, false);
  assert.equal(validateReason('corto').ok, false);
  assert.equal(validateReason('motivo válido').ok, true);
  assert.equal(validateSriAction({ action: 'reintentar', collection: 'facturas', docId: 'd1', reason: '' }).ok, false);
  assert.equal(validateBillingAction({ action: 'courtesy', plan: 'pro', days: 30, amount: 0, reason: 'x' }).ok, false);
  assert.equal(validateBillingAction({ action: 'refund', plan: 'pro', days: 0, amount: 10, reason: 'cobro duplicado' }).ok, true);
  assert.equal(validateLegalAction({ action: 'void', reason: 'x' }).ok, false);
  assert.equal(validateLegalAction({ action: 'addendum', title: 'Adenda', body: 'Texto de la adenda acordada', reason: 'acuerdo con cliente' }).ok, true);
});

/* ---------- Impersonación solo lectura ---------- */

test('impersonación: solo el dueño de la sesión, su empresa y dentro de 30 min', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const session = { uid: 'u1', companyId: 'x', expiresAt: '2026-12-16T12:20:00Z', endedAt: null };
  assert.equal(impersonationActive(session, 'u1', 'x', now), true);
  assert.equal(impersonationActive(session, 'u2', 'x', now), false);
  assert.equal(impersonationActive(session, 'u1', 'y', now), false);
  assert.equal(impersonationActive({ ...session, endedAt: '2026-12-16T12:05:00Z' }, 'u1', 'x', now), false);
  assert.equal(impersonationActive(session, 'u1', 'x', new Date('2026-12-16T12:21:00Z')), false);
});

/* ---------- Aislamiento entre empresas en lógica pura ---------- */

const company = (id: string, name: string): CompanyRow => ({
  id, name, legalName: '', ruc: '', plan: 'pro', subscriptionStatus: 'active',
  status: 'active', ownerId: `owner-${id}`, ownerEmail: '', planExpiresAt: null,
  createdAt: null, isTestAccount: false,
});

test('aislamiento: problemas SRI de una empresa no contaminan a otra', () => {
  const doc = (companyId: string, id: string): SriDocRow => ({
    companyId, collection: 'facturas', id, numero: id, fechaEmision: null, total: 1,
    estadoSRI: 'RECHAZADO', clase: 'rechazado', clienteNombre: '', requiereRevision: false,
    intentos: 0, proximoReintento: null,
  });
  const rows = aggregateSri(
    [{ id: 'x', name: 'X', ruc: '', plan: 'pro', isTestAccount: false },
     { id: 'y', name: 'Y', ruc: '', plan: 'pro', isTestAccount: false }],
    new Map(), [doc('x', 'a'), doc('x', 'b')],
  );
  assert.equal(rows.find((r) => r.companyId === 'x')?.rechazados, 2);
  assert.equal(rows.find((r) => r.companyId === 'y')?.totalProblemas, 0);
});

test('aislamiento: filtros de billing y legal respetan la empresa', () => {
  const billing = (id: string, name: string): BillingCompany => ({
    ...company(id, name), billingSource: '', planActivatedAt: null, courtesyUntil: null,
    lastPaymentAt: null, lastPaymentAmount: null, lastPaymentSource: '',
  });
  const cs = [billing('x', 'Alfa'), billing('y', 'Beta')];
  assert.deepEqual(filterBilling(cs, { q: 'alfa' }).map((c) => c.id), ['x']);
  const legalRows: LegalRow[] = [
    { company: company('x', 'Alfa'), contract: null, status: 'sin_contrato', alert: true },
    { company: company('y', 'Beta'), contract: null, status: 'sin_contrato', alert: false },
  ];
  assert.deepEqual(filterLegal(legalRows, { q: 'beta' }).map((r) => r.company.id), ['y']);
});
