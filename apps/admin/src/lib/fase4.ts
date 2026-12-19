import { createHash } from 'node:crypto';
import { clean } from './fase1';

/**
 * Fase 4 — lógica pura (testeable sin Firebase):
 * 1) Cadena de hashes de la bitácora interna.
 * 2) Construcción de alertas desde conteos reales de cada módulo.
 * 3) Filtros de la vista de auditoría.
 */

/* ---------- Cadena de auditoría ---------- */

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

export type AuditRecord = {
  id: string;
  seq: number | null;
  action: string;
  result: string;
  uid: string | null;
  email: string | null;
  role: string | null;
  reason: string | null;
  target: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string | null;
  source: string | null;
  prevHash: string | null;
  hash: string | null;
};

export const sha256Hex = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * Contenido canónico que entra al hash: arreglo JSON en orden fijo con todos
 * los campos del registro (incluido prevHash y seq). Cambiar cualquier campo
 * guardado cambia el hash recalculado y el verificador lo detecta.
 */
export function auditCanonical(r: Omit<AuditRecord, 'hash'>): string {
  return JSON.stringify([
    'contabflow-admin-audit-v1',
    r.id, r.seq, r.action, r.result, r.uid, r.email, r.role,
    r.reason, r.target, r.ip, r.userAgent, r.createdAt, r.source, r.prevHash,
  ]);
}

export function auditHash(r: Omit<AuditRecord, 'hash'>): string {
  return sha256Hex(auditCanonical(r));
}

export type ChainStatus = 'ok' | 'legado' | 'alterado' | 'roto';

export const CHAIN_STATUS_LABEL: Record<ChainStatus, string> = {
  ok: 'Íntegro',
  legado: 'Legado sin cadena',
  alterado: 'Alterado',
  roto: 'Cadena rota',
};

export type VerifiedAuditRecord = AuditRecord & { chain: ChainStatus; chainNote: string };

export type ChainSummary = {
  total: number;
  chained: number;
  legacy: number;
  ok: number;
  altered: number;
  broken: number;
  /** true si no hay alterados ni rotos entre los registros con cadena. */
  intact: boolean;
  headHash: string | null;
  headSeq: number | null;
};

/**
 * Verifica la cadena sobre los registros ordenados de más antiguo a más nuevo.
 * - Sin hash/prevHash/seq: «legado sin cadena» (histórico anterior a Fase 4), no error.
 * - Hash recalculado distinto del guardado: «alterado».
 * - prevHash que no apunta al hash del registro encadenado anterior (o seq no
 *   consecutivo): «roto» — típico de un registro borrado o insertado.
 * El primer registro encadenado debe apuntar al hash génesis; si la lectura está
 * acotada (ventana parcial) ese primer enlace se acepta como ancla y se anota.
 */
export function verifyAuditChain(recordsAsc: AuditRecord[]): { records: VerifiedAuditRecord[]; summary: ChainSummary } {
  const out: VerifiedAuditRecord[] = [];
  let prevChained: AuditRecord | null = null;
  let legacy = 0, ok = 0, altered = 0, broken = 0;
  for (const r of recordsAsc) {
    if (!r.hash || !r.prevHash || r.seq === null) {
      legacy += 1;
      out.push({ ...r, chain: 'legado', chainNote: 'Registro histórico anterior a la cadena de hashes.' });
      continue;
    }
    const recomputed = auditHash(r);
    if (recomputed !== r.hash) {
      altered += 1;
      out.push({ ...r, chain: 'alterado', chainNote: 'El contenido no coincide con su hash: el registro fue modificado.' });
      prevChained = r;
      continue;
    }
    if (prevChained) {
      const linkOk = r.prevHash === prevChained.hash && r.seq === (prevChained.seq ?? 0) + 1;
      if (!linkOk) {
        broken += 1;
        out.push({ ...r, chain: 'roto', chainNote: 'El enlace con el registro anterior no coincide: pudo borrarse o insertarse un registro.' });
        prevChained = r;
        continue;
      }
    } else if (r.prevHash !== AUDIT_GENESIS_HASH) {
      // Ventana parcial de lectura: no vemos el inicio de la cadena.
      ok += 1;
      out.push({ ...r, chain: 'ok', chainNote: 'Ancla de la ventana leída: su predecesor está fuera del rango cargado.' });
      prevChained = r;
      continue;
    }
    ok += 1;
    out.push({ ...r, chain: 'ok', chainNote: '' });
    prevChained = r;
  }
  return {
    records: out,
    summary: {
      total: recordsAsc.length,
      chained: ok + altered + broken,
      legacy, ok, altered, broken,
      intact: altered === 0 && broken === 0,
      headHash: prevChained?.hash ?? null,
      headSeq: prevChained?.seq ?? null,
    },
  };
}

const norm = (v: unknown) => clean(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function filterAudit(
  records: VerifiedAuditRecord[],
  f: { q?: string; action?: string; result?: string; target?: string; from?: string; to?: string },
): VerifiedAuditRecord[] {
  const q = norm(f.q);
  const target = norm(f.target);
  return records.filter((r) => {
    if (q && !norm(`${r.email || ''} ${r.uid || ''} ${r.reason || ''}`).includes(q)) return false;
    if (f.action && r.action !== f.action) return false;
    if (f.result && r.result !== f.result) return false;
    if (target && !norm(r.target || '').includes(target)) return false;
    const day = (r.createdAt || '').slice(0, 10);
    if (f.from && (!day || day < f.from)) return false;
    if (f.to && (!day || day > f.to)) return false;
    return true;
  });
}

/* ---------- Alertas ---------- */

export type AlertSeverity = 'critica' | 'alta' | 'media' | 'info';

export const ALERT_SEVERITY_LABEL: Record<AlertSeverity, string> = {
  critica: 'Crítica', alta: 'Alta', media: 'Media', info: 'Info',
};

export type InternalAlert = {
  id: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  href: string;
  count: number;
};

export type AlertInputs = {
  ticketsSlaOverdue: number;
  ticketsUnanswered: number;
  trialsExpiring: number;
  overdueCharges: number;
  paidWithoutContract: number;
  contractsExpiring: number;
  sriRejected: number;
  sriRecurrentCompanies: number;
  sriPending: number;
  certsExpired: number;
  certsExpiring: number;
  deniedRecent: number;
  activeImpersonations: number;
};

const SEVERITY_ORDER: Record<AlertSeverity, number> = { critica: 0, alta: 1, media: 2, info: 3 };

/** Solo se generan alertas con conteo > 0, ordenadas por severidad. */
export function buildAlerts(i: AlertInputs): InternalAlert[] {
  const defs: (InternalAlert & { when: number })[] = [
    { id: 'sla-vencido', severity: 'critica', count: i.ticketsSlaOverdue, when: i.ticketsSlaOverdue, title: 'Tickets con SLA de respuesta vencido', detail: 'Clientes esperando primera respuesta fuera de plazo.', href: '/soporte' },
    { id: 'cert-vencido', severity: 'critica', count: i.certsExpired, when: i.certsExpired, title: 'Certificados de firma vencidos', detail: 'Esas empresas no pueden emitir comprobantes hasta renovar.', href: '/sri?filtro=cert_alerta' },
    { id: 'sri-rechazados', severity: 'alta', count: i.sriRejected, when: i.sriRejected, title: 'Comprobantes rechazados por el SRI', detail: 'Requieren corrección o solicitud de revisión.', href: '/sri?filtro=rechazados' },
    { id: 'sin-contrato', severity: 'alta', count: i.paidWithoutContract, when: i.paidWithoutContract, title: 'Empresas pagas sin contrato aceptado', detail: 'Clientes activos pagando sin evidencia de aceptación.', href: '/legal?status=alert' },
    { id: 'cobros-vencidos', severity: 'alta', count: i.overdueCharges, when: i.overdueCharges, title: 'Cobros vencidos', detail: 'Pago vencido o plan pago expirado.', href: '/billing?status=overdue' },
    { id: 'sri-recurrentes', severity: 'alta', count: i.sriRecurrentCompanies, when: i.sriRecurrentCompanies, title: 'Empresas con errores SRI recurrentes', detail: '3 o más comprobantes con problema por empresa.', href: '/sri?filtro=recurrentes' },
    { id: 'sin-respuesta', severity: 'media', count: i.ticketsUnanswered, when: i.ticketsUnanswered, title: 'Tickets sin respuesta', detail: 'Abiertos y todavía sin primera respuesta de soporte.', href: '/soporte' },
    { id: 'cert-por-vencer', severity: 'media', count: i.certsExpiring, when: i.certsExpiring, title: 'Certificados por vencer (30 días)', detail: 'Avisar a las empresas antes de que venzan.', href: '/sri?filtro=cert_alerta' },
    { id: 'contratos-por-vencer', severity: 'media', count: i.contractsExpiring, when: i.contractsExpiring, title: 'Contratos por vencer', detail: 'Contratos aceptados cerca de su fecha de fin.', href: '/legal' },
    { id: 'trials-por-vencer', severity: 'media', count: i.trialsExpiring, when: i.trialsExpiring, title: 'Pruebas por vencer (7 días)', detail: 'Oportunidad de convertir a plan pago.', href: '/billing' },
    { id: 'sri-pendientes', severity: 'media', count: i.sriPending, when: i.sriPending, title: 'Comprobantes pendientes en el SRI', detail: 'En cola de reintentos automática.', href: '/sri?filtro=pendientes' },
    { id: 'accesos-denegados', severity: 'media', count: i.deniedRecent, when: i.deniedRecent, title: 'Accesos denegados recientes (7 días)', detail: 'Intentos rechazados en la app interna; revisar en Auditoría.', href: '/auditoria?result=denied' },
    { id: 'impersonaciones', severity: 'info', count: i.activeImpersonations, when: i.activeImpersonations, title: 'Vistas de soporte activas ahora', detail: 'Impersonaciones solo lectura en curso (30 min).', href: '/auditoria?action=impersonation_start' },
  ];
  return defs
    .filter((d) => d.when > 0)
    .map(({ when: _when, ...alert }) => alert)
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.count - a.count);
}

export function alertSummary(alerts: InternalAlert[]) {
  return {
    total: alerts.length,
    critica: alerts.filter((a) => a.severity === 'critica').length,
    alta: alerts.filter((a) => a.severity === 'alta').length,
    media: alerts.filter((a) => a.severity === 'media').length,
    info: alerts.filter((a) => a.severity === 'info').length,
  };
}

/** Texto plano del resumen diario (panel y correo comparten la misma fuente). */
export function alertsDigestText(alerts: InternalAlert[], dateLabel: string): string {
  if (!alerts.length) return `Resumen de alertas ContabFlow (${dateLabel}): sin alertas activas. Todo en orden.`;
  const lines = alerts.map((a) => `- [${ALERT_SEVERITY_LABEL[a.severity]}] ${a.title}: ${a.count}. ${a.detail}`);
  return `Resumen de alertas ContabFlow (${dateLabel}):\n${lines.join('\n')}\n\nDetalle en https://admin.iatalenthub.com/alertas`;
}
