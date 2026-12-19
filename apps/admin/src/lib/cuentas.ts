/**
 * Borrado de los datos de una cuenta cancelada (ítem 63). Reglas puras,
 * migradas tal cual de src/lib/account-deletion.ts de la raíz al retirar
 * /admin/cuentas-canceladas de la app de clientes (PR #83).
 *
 * Acuerdo de encargo, cláusula 11: al terminar el servicio el cliente tiene 30 días para exportar
 * su información; vencido ese plazo, ContabFlow elimina los datos en un máximo de 90 días.
 * Decisión del dueño (dic-2026): solo se borran las cuentas que el dueño CANCELÓ (no las vencidas
 * por falta de pago), y cada borrado lo confirma un administrador de la plataforma.
 */
import { hoyEcuador } from './uso';

/** Días para exportar después del vencimiento (los usan también los recordatorios y Mi suscripción). */
export const EXPORT_WINDOW_DAYS = 30;
export const DELETION_MAX_DAYS = 90;

const addDays = (isoDate: string, days: number) => {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Igual que parsePlanExpiration de src/lib/billing.ts de la raíz. */
export function parsePlanExpiration(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value
    && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  return null;
}

export type DeletionStatus =
  | { eligible: true; expiresOn: string; exportUntil: string; deleteBy: string; overdue: boolean }
  | { eligible: false; reason: string; exportUntil?: string };

export function deletionStatus(
  company: Record<string, any>,
  options: { today?: string; platformCompanyId?: string; companyId?: string } = {}
): DeletionStatus {
  const today = options.today ?? hoyEcuador();
  if (options.platformCompanyId && options.companyId === options.platformCompanyId) {
    return { eligible: false, reason: 'Es la empresa emisora de la plataforma.' };
  }
  if (company?.cancelacion?.estado !== 'solicitada') return { eligible: false, reason: 'La suscripción no está cancelada.' };
  const expiresAt = parsePlanExpiration(company.planExpiresAt);
  if (!expiresAt) return { eligible: false, reason: 'No tiene fecha de vencimiento del plan.' };
  const expiresOn = hoyEcuador(expiresAt);
  const exportUntil = addDays(expiresOn, EXPORT_WINDOW_DAYS);
  if (today <= exportUntil) {
    return { eligible: false, reason: `Todavía puede exportar sus datos hasta el ${exportUntil}.`, exportUntil };
  }
  const deleteBy = addDays(exportUntil, DELETION_MAX_DAYS);
  return { eligible: true, expiresOn, exportUntil, deleteBy, overdue: today > deleteBy };
}

/** Prefijos de Blob de una empresa (mismos que usa src/lib/blob-files.ts de la raíz). */
export const companyBlobPrefixes = (companyId: string) =>
  ['company-assets', 'billing-proofs', 'uploads'].map((root) => `${root}/${companyId}/`);

/**
 * Qué pasa con cada miembro: si no pertenece a otra empresa, se borra su acceso; si pertenece,
 * se le quita esta empresa y se cambia su empresa activa si era esta.
 */
export function memberPlan(companyId: string, profile: Record<string, any> | undefined) {
  const others = (Array.isArray(profile?.companyIds) ? profile!.companyIds : []).map(String).filter((id: string) => id && id !== companyId);
  if (!others.length) return { action: 'delete' as const };
  const active = String(profile?.activeCompanyId ?? '');
  return { action: 'keep' as const, companyIds: others, activeCompanyId: active && active !== companyId ? active : others[0] };
}

/**
 * Validación del borrado desde la app interna: motivo obligatorio (≥8, como
 * Billing/Legal/SRI) + confirmación escrita con el RUC (o el id si no tiene
 * RUC), igual que pedía el panel viejo.
 */
export function validateDeletion(input: { reason?: unknown; confirmacion?: unknown }, expected: string):
  | { ok: true; reason: string }
  | { ok: false; error: string } {
  const reason = String(input.reason ?? '').trim();
  if (reason.length < 8) return { ok: false, error: 'El motivo del borrado es obligatorio (mínimo 8 caracteres).' };
  if (String(input.confirmacion ?? '').trim() !== expected) {
    return { ok: false, error: 'Escribe el RUC de la empresa para confirmar el borrado.' };
  }
  return { ok: true, reason };
}
