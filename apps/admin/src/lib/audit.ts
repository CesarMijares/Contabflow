import 'server-only';
import admin from 'firebase-admin';
import { adminDb } from './firebase-admin';
import type { InternalRole } from './access';
import { AUDIT_GENESIS_HASH, auditHash, type AuditRecord } from './fase4';

export type AuditAction = 'login' | 'logout' | 'access_denied' | 'soporte_view' | 'soporte_reply' | 'soporte_status' | 'empresas_view' | 'billing_view' | 'billing_action' | 'legal_view' | 'legal_action' | 'legal_accept' | 'sri_view' | 'sri_action' | 'impersonation_start' | 'impersonation_view' | 'impersonation_end' | 'auditoria_view' | 'alertas_view' | 'uso_view' | 'cuentas_view' | 'cuentas_delete' | 'ruta_probador' | 'ruta_demo' | 'ruta_demo_usuario' | 'mfa_reset' | 'plan_matrix_action';

export function requestMeta(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return {
    ip: forwarded || request.headers.get('x-real-ip') || null,
    userAgent: request.headers.get('user-agent')?.slice(0, 500) || null,
  };
}

const iso = (v: unknown): string | null =>
  (!v ? null : typeof (v as { toDate?: unknown }).toDate === 'function'
    ? (v as { toDate: () => Date }).toDate().toISOString()
    : typeof v === 'string' ? v : null);

/**
 * Bitácora append-only con cadena de hashes (Fase 4).
 *
 * Cada registro nuevo guarda seq consecutivo, prevHash (hash del registro
 * anterior) y hash = SHA-256 del contenido canónico (ver fase4.ts). La
 * escritura va en una transacción de Firestore sobre el documento cabecera
 * internal_audit_chain/head { lastHash, lastSeq }: dos escrituras concurrentes
 * se serializan (Firestore reintenta la transacción que pierde) y la cadena
 * nunca se bifurca. Si la transacción falla tras los reintentos de Firestore,
 * writeAudit lanza y el llamador decide (la mayoría ya captura con catch).
 *
 * createdAt se fija con Timestamp.now() del servidor (no serverTimestamp)
 * porque el hash necesita el valor exacto que quedará guardado.
 * Nunca registra tokens, contraseñas ni códigos MFA.
 */
export async function writeAudit(input: {
  request: Request;
  action: AuditAction;
  result: 'success' | 'denied' | 'error';
  uid?: string | null;
  email?: string | null;
  role?: InternalRole | null;
  reason?: string | null;
  target?: string | null;
}) {
  const meta = requestMeta(input.request);
  const db = adminDb();
  const logRef = db.collection('internal_audit_logs').doc();
  const headRef = db.collection('internal_audit_chain').doc('head');
  const now = admin.firestore.Timestamp.now();
  const base = {
    id: logRef.id,
    action: input.action,
    result: input.result,
    uid: input.uid ?? null,
    email: input.email ? input.email.trim().toLowerCase() : null,
    role: input.role ?? null,
    reason: input.reason ?? null,
    target: input.target ?? null,
    ip: meta.ip,
    userAgent: meta.userAgent,
    createdAt: now.toDate().toISOString(),
    source: 'apps/admin',
  };
  await db.runTransaction(async (tx) => {
    const head = await tx.get(headRef);
    const lastHash = head.exists ? String(head.data()?.lastHash || AUDIT_GENESIS_HASH) : AUDIT_GENESIS_HASH;
    const lastSeq = head.exists ? Number(head.data()?.lastSeq || 0) : 0;
    const record = { ...base, seq: lastSeq + 1, prevHash: lastHash };
    const hash = auditHash(record);
    tx.set(logRef, { ...record, createdAt: now, hash });
    tx.set(headRef, { lastHash: hash, lastSeq: record.seq, updatedAt: now });
  });
}

function toRecord(id: string, d: Record<string, unknown>): AuditRecord {
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    id,
    seq: typeof d.seq === 'number' ? d.seq : null,
    action: String(d.action || ''),
    result: String(d.result || ''),
    uid: s(d.uid), email: s(d.email), role: s(d.role),
    reason: s(d.reason), target: s(d.target),
    ip: s(d.ip), userAgent: s(d.userAgent),
    createdAt: iso(d.createdAt), source: s(d.source),
    prevHash: s(d.prevHash), hash: s(d.hash),
  };
}

/**
 * Lee la bitácora (acotado) ordenada de más antigua a más nueva para verificar
 * la cadena. Sin orderBy para no exigir índice compuesto: se ordena en memoria
 * por seq (encadenados) y fecha (legado).
 */
export async function listAuditLogs(limit = 1000): Promise<AuditRecord[]> {
  const snap = await adminDb().collection('internal_audit_logs').limit(limit).get();
  return snap.docs
    .map((doc) => toRecord(doc.id, doc.data()))
    .sort((a, b) => {
      if (a.seq !== null && b.seq !== null) return a.seq - b.seq;
      if (a.seq !== null) return 1;
      if (b.seq !== null) return -1;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
}

/** Accesos denegados recientes para el centro de alertas. */
export async function recentDeniedCount(days = 7): Promise<number> {
  const snap = await adminDb().collection('internal_audit_logs')
    .where('result', '==', 'denied').limit(200).get().catch(() => null);
  if (!snap) return 0;
  const since = Date.now() - days * 86_400_000;
  return snap.docs.filter((doc) => {
    const at = iso(doc.data().createdAt);
    return at ? new Date(at).getTime() >= since : false;
  }).length;
}
