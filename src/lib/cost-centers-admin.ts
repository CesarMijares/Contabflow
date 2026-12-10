import { adminDb } from '@/lib/firebase-admin';
import {
  applyCostCenters,
  centerForDocument,
  centerForPosting,
  type CenterDefaults,
  type CenterKind,
  type CostCenter,
} from '@/lib/cost-centers';

/** Centros de costo de una empresa, si son obligatorios y los de por defecto (config/centros_costo). */
export async function loadCostCenters(companyId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const [centersSnap, settingsSnap] = await Promise.all([
    companyRef.collection('centros_costo').get(),
    companyRef.collection('config').doc('centros_costo').get(),
  ]);
  const centers: CostCenter[] = centersSnap.docs.map((d) => {
    const c = d.data();
    return { id: d.id, code: String(c.code ?? ''), name: String(c.name ?? ''), active: c.active !== false };
  });
  const settings = settingsSnap.data() ?? {};
  const defaults: CenterDefaults = {
    sales: String(settings.defaultSalesCenterId ?? ''),
    purchases: String(settings.defaultPurchasesCenterId ?? ''),
  };
  return { centers, required: settings.required === true, defaults };
}

const accountingError = (message: string) => {
  const error = new Error(`Error Contable: ${message}`);
  (error as Error & { code?: string }).code = 'CC-001';
  return error;
};

/** Centro de un documento que guarda el usuario: el id o un mensaje para responder 400. */
export async function checkDocumentCenter(companyId: string, kind: CenterKind, requested: unknown) {
  const { centers, defaults, required } = await loadCostCenters(companyId);
  return centerForDocument(centers, defaults, kind, requested, required);
}

/** Centro para un asiento automático: nunca lanza error. */
export async function resolvePostingCenter(companyId: string, kind: CenterKind, requested: unknown) {
  const { centers, defaults } = await loadCostCenters(companyId);
  return centerForPosting(centers, defaults, kind, requested);
}

/**
 * Valida y limpia el centro de costo de las líneas de un asiento manual antes de guardarlo.
 * Lanza un error contable (400) si una línea no cumple.
 */
export async function applyCostCentersAdmin<T extends { accountId: string; centroCostoId?: string | null }>(companyId: string, lines: T[]) {
  const hasAny = lines.some((l) => String(l.centroCostoId ?? '').trim());
  const { centers, required } = await loadCostCenters(companyId);
  if (!hasAny && !required) return lines.map((l) => ({ ...l, centroCostoId: '' }));
  const accountIds = [...new Set(lines.map((l) => l.accountId).filter(Boolean))];
  const snaps = await Promise.all(accountIds.map((id) => adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').doc(id).get()));
  const types = new Map(snaps.filter((s) => s.exists).map((s) => [s.id, String(s.data()?.type ?? '')]));
  const result = applyCostCenters(lines, types, centers, required);
  if ('error' in result) throw accountingError(result.error);
  return result.lines;
}
