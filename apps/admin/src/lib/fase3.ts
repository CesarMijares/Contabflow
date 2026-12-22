import { clean } from './fase1';

/**
 * Fase 3 — Operación SRI e impersonación solo lectura (lógica pura, testeable).
 *
 * Modelo real de la app principal (verificado en el código):
 * - Comprobantes en companies/{id}/{facturas,notasCredito,notasDebito,retenciones,
 *   guiasRemision,liquidacionesCompra} con estadoSRI, numero, fechaEmision, total,
 *   sriReintento {intentos, proximo} y sriRequiereRevision.
 * - Cola de reintentos sri_retry_queue/{companyId__[collection__]docId} procesada por
 *   el cron de la app principal: reenvía el MISMO XML firmado. Adelantar nextAttemptAt
 *   es la forma segura de pedir un reintento sin duplicar la lógica de envío/firma.
 * - Certificado en companies/{id}/config/perfil_firma: certificado_pathname,
 *   certificado_nombre, fecha_vigencia, propietario, certificado_verificado_at.
 */

export const SRI_COLLECTIONS = [
  'facturas', 'notasCredito', 'notasDebito', 'retenciones', 'guiasRemision', 'liquidacionesCompra',
] as const;
export type SriCollection = (typeof SRI_COLLECTIONS)[number];

export const SRI_COLLECTION_LABEL: Record<SriCollection, string> = {
  facturas: 'Factura',
  notasCredito: 'Nota de crédito',
  notasDebito: 'Nota de débito',
  retenciones: 'Retención',
  guiasRemision: 'Guía de remisión',
  liquidacionesCompra: 'Liquidación de compra',
};

export function isSriCollection(v: unknown): v is SriCollection {
  return (SRI_COLLECTIONS as readonly string[]).includes(clean(v));
}

/** Estados transitorios que la cola de reintentos de la app principal procesa. */
export const RETRYABLE_SRI_STATES = ['PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'] as const;

export type SriClass = 'autorizado' | 'rechazado' | 'pendiente' | 'error' | 'no_aplica' | 'sin_enviar' | 'otro';

export function classifySriState(estado: unknown): SriClass {
  const e = clean(estado).toUpperCase();
  if (!e || e === 'NO ENVIADO' || e === 'BORRADOR') return 'sin_enviar';
  if (e === 'AUTORIZADO' || e === 'AUTORIZADA') return 'autorizado';
  if (e === 'NO APLICA' || e === 'APERTURA') return 'no_aplica';
  if ((RETRYABLE_SRI_STATES as readonly string[]).includes(e)) return 'pendiente';
  if (e.includes('RECHAZ') || e.includes('DEVUELT') || e.includes('NO AUTORIZADO')) return 'rechazado';
  if (e.includes('ERROR') || e.includes('FALL')) return 'error';
  return 'otro';
}

export const SRI_CLASS_LABEL: Record<SriClass, string> = {
  autorizado: 'Autorizado',
  rechazado: 'Rechazado',
  pendiente: 'Pendiente / en proceso',
  error: 'Error',
  no_aplica: 'No aplica',
  sin_enviar: 'Sin enviar',
  otro: 'Otro estado',
};

/** Solo los estados transitorios pueden reintentarse vía la cola existente. */
export function canRetrySri(estado: unknown): boolean {
  return classifySriState(estado) === 'pendiente';
}

export type CertStatus = 'sin_certificado' | 'sin_verificar' | 'vencido' | 'por_vencer' | 'vigente';

export const CERT_STATUS_LABEL: Record<CertStatus, string> = {
  sin_certificado: 'Sin certificado',
  sin_verificar: 'Sin verificar',
  vencido: 'Vencido',
  por_vencer: 'Por vencer (30 días)',
  vigente: 'Vigente',
};

export function certStatus(
  cert: { certificado_pathname?: unknown; fecha_vigencia?: unknown; certificado_verificado_at?: unknown } | null | undefined,
  now = new Date(),
): CertStatus {
  if (!cert || !clean(cert.certificado_pathname)) return 'sin_certificado';
  const vigencia = clean(cert.fecha_vigencia);
  const fecha = vigencia ? new Date(vigencia) : null;
  if (!fecha || Number.isNaN(fecha.getTime())) return 'sin_verificar';
  const dias = (fecha.getTime() - now.getTime()) / 86_400_000;
  if (dias < 0) return 'vencido';
  if (dias <= 30) return 'por_vencer';
  return 'vigente';
}

export type SriDocRow = {
  companyId: string;
  collection: SriCollection;
  id: string;
  numero: string;
  fechaEmision: string | null;
  total: number;
  estadoSRI: string;
  clase: SriClass;
  clienteNombre: string;
  requiereRevision: boolean;
  intentos: number;
  proximoReintento: string | null;
};

export type SriCompanyRow = {
  companyId: string;
  name: string;
  ruc: string;
  plan: string;
  isTestAccount: boolean;
  cert: CertStatus;
  certVigencia: string | null;
  certNombre: string;
  rechazados: number;
  pendientes: number;
  errores: number;
  requiereRevision: number;
  totalProblemas: number;
  ultimoProblema: string | null;
};

export function aggregateSri(
  companies: { id: string; name: string; ruc: string; plan: string; isTestAccount: boolean }[],
  certs: Map<string, { status: CertStatus; vigencia: string | null; nombre: string }>,
  docs: SriDocRow[],
): SriCompanyRow[] {
  const byCompany = new Map<string, SriDocRow[]>();
  for (const d of docs) {
    if (d.clase === 'autorizado' || d.clase === 'no_aplica' || d.clase === 'sin_enviar') continue;
    const list = byCompany.get(d.companyId) || [];
    list.push(d);
    byCompany.set(d.companyId, list);
  }
  return companies.map((c) => {
    const list = byCompany.get(c.id) || [];
    const cert = certs.get(c.id);
    return {
      companyId: c.id, name: c.name, ruc: c.ruc, plan: c.plan, isTestAccount: c.isTestAccount,
      cert: cert?.status ?? 'sin_certificado',
      certVigencia: cert?.vigencia ?? null,
      certNombre: cert?.nombre ?? '',
      rechazados: list.filter((d) => d.clase === 'rechazado').length,
      pendientes: list.filter((d) => d.clase === 'pendiente').length,
      errores: list.filter((d) => d.clase === 'error' || d.clase === 'otro').length,
      requiereRevision: list.filter((d) => d.requiereRevision).length,
      totalProblemas: list.length,
      ultimoProblema: list.map((d) => d.fechaEmision || '').sort().at(-1) || null,
    };
  }).sort((a, b) => b.totalProblemas - a.totalProblemas || a.name.localeCompare(b.name, 'es'));
}

const norm = (v: unknown) => clean(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function filterSri(rows: SriCompanyRow[], q: string, filtro: string): SriCompanyRow[] {
  const query = norm(q);
  return rows.filter((r) => {
    if (query && !norm(`${r.name} ${r.ruc}`).includes(query)) return false;
    switch (filtro) {
      case 'problemas': return r.totalProblemas > 0;
      case 'rechazados': return r.rechazados > 0;
      case 'pendientes': return r.pendientes > 0;
      case 'revision': return r.requiereRevision > 0;
      case 'sin_certificado': return r.cert === 'sin_certificado';
      case 'cert_alerta': return r.cert === 'vencido' || r.cert === 'por_vencer' || r.cert === 'sin_verificar';
      case 'recurrentes': return r.totalProblemas >= 3;
      default: return true;
    }
  });
}

/** Motivo obligatorio de toda acción puntual (mismo estándar que Billing/Legal). */
export function validateReason(reason: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const r = clean(reason);
  if (r.length < 8) return { ok: false, error: 'El motivo es obligatorio (mínimo 8 caracteres).' };
  return { ok: true, reason: r.slice(0, 500) };
}

export type SriActionInput =
  | { ok: true; action: 'reintentar'; collection: SriCollection; docId: string; reason: string }
  | { ok: true; action: 'solicitar_revision'; collection: SriCollection; docId: string; reason: string }
  | { ok: false; error: string };

export function validateSriAction(body: Record<string, unknown>): SriActionInput {
  const action = clean(body.action);
  if (action !== 'reintentar' && action !== 'solicitar_revision') {
    return { ok: false, error: 'Acción SRI no válida.' };
  }
  if (!isSriCollection(body.collection)) return { ok: false, error: 'Tipo de comprobante no válido.' };
  const docId = clean(body.docId);
  if (!docId || docId.includes('/')) return { ok: false, error: 'Comprobante no válido.' };
  const r = validateReason(body.reason);
  if (!r.ok) return r;
  return { ok: true, action, collection: body.collection, docId, reason: r.reason };
}

/** Impersonación solo lectura: sesión corta de 30 minutos, siempre con motivo. */
export const IMPERSONATION_MINUTES = 30;

export function impersonationExpiry(now = new Date()): Date {
  return new Date(now.getTime() + IMPERSONATION_MINUTES * 60_000);
}

export function impersonationActive(
  session: { uid?: unknown; companyId?: unknown; expiresAt?: unknown; endedAt?: unknown } | null | undefined,
  uid: string,
  companyId: string,
  now = new Date(),
): boolean {
  if (!session || session.endedAt) return false;
  if (clean(session.uid) !== uid || clean(session.companyId) !== companyId) return false;
  const exp = session.expiresAt instanceof Date ? session.expiresAt : new Date(clean(session.expiresAt));
  return !Number.isNaN(exp.getTime()) && exp.getTime() > now.getTime();
}
