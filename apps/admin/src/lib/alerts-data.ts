import 'server-only';
import { adminDb } from './firebase-admin';
import { clean } from './fase1';
import { panelStats } from './billing-data';
import { listLegalRows } from './legal-data';
import { sriOverview } from './sri-data';
import { recentDeniedCount } from './audit';
import { impersonationActive } from './fase3';
import { buildAlerts, type InternalAlert } from './fase4';

/**
 * Centro de alertas (Fase 4): se calcula al vuelo desde los mismos datos
 * reales de cada módulo; no se guarda estado de alertas ni se inventan conteos.
 * Cada fuente que falla aporta 0 y queda anotada en `degraded`.
 */
const iso = (v: unknown): string | null =>
  (!v ? null : typeof (v as { toDate?: unknown }).toDate === 'function'
    ? (v as { toDate: () => Date }).toDate().toISOString()
    : typeof v === 'string' ? v : null);

async function activeImpersonations(): Promise<number> {
  const snap = await adminDb().collection('internal_impersonation_sessions').limit(200).get().catch(() => null);
  if (!snap) return 0;
  const now = new Date();
  return snap.docs.filter((doc) => {
    const d = doc.data();
    return impersonationActive(
      { uid: clean(d.uid), companyId: clean(d.companyId), expiresAt: iso(d.expiresAt), endedAt: iso(d.endedAt) },
      clean(d.uid), clean(d.companyId), now,
    );
  }).length;
}

export async function collectAlerts(): Promise<{
  alerts: InternalAlert[];
  stats: Awaited<ReturnType<typeof panelStats>> | null;
  legal: { alerts: number; expiring: number; accepted: number } | null;
  sri: Awaited<ReturnType<typeof sriOverview>>['totals'] | null;
  degraded: string[];
}> {
  const degraded: string[] = [];
  const guard = async <T>(name: string, p: Promise<T>): Promise<T | null> => {
    try { return await p; } catch { degraded.push(name); return null; }
  };
  const [stats, legalRows, sri, denied, impersonations] = await Promise.all([
    guard('panel/billing', panelStats()),
    guard('legal', listLegalRows()),
    guard('sri', sriOverview()),
    guard('auditoría', recentDeniedCount(7)),
    guard('impersonaciones', activeImpersonations()),
  ]);
  const legal = legalRows ? {
    alerts: legalRows.filter((r) => r.alert).length,
    expiring: legalRows.filter((r) => r.status === 'por_vencer').length,
    accepted: legalRows.filter((r) => r.status === 'accepted' || r.status === 'por_vencer').length,
  } : null;
  const sriTotals = sri?.totals ?? null;
  const certsExpired = sri ? sri.rows.filter((r) => r.cert === 'vencido').length : 0;
  const certsExpiring = sri ? sri.rows.filter((r) => r.cert === 'por_vencer').length : 0;
  const alerts = buildAlerts({
    ticketsSlaOverdue: stats?.slaOverdue ?? 0,
    ticketsUnanswered: stats?.unanswered ?? 0,
    trialsExpiring: stats?.trialsSoon.length ?? 0,
    overdueCharges: stats?.overdue.length ?? 0,
    paidWithoutContract: legal?.alerts ?? 0,
    contractsExpiring: legal?.expiring ?? 0,
    sriRejected: sriTotals?.rechazados ?? 0,
    sriRecurrentCompanies: sriTotals?.recurrentes ?? 0,
    sriPending: sriTotals?.pendientes ?? 0,
    certsExpired,
    certsExpiring,
    deniedRecent: denied ?? 0,
    activeImpersonations: impersonations ?? 0,
  });
  return { alerts, stats, legal, sri: sriTotals, degraded };
}
