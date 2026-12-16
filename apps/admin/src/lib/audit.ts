import 'server-only';
import { adminDb, serverTimestamp } from './firebase-admin';
import type { InternalRole } from './access';

export type AuditAction = 'login' | 'logout' | 'access_denied' | 'soporte_view' | 'soporte_reply' | 'soporte_status' | 'empresas_view' | 'billing_view' | 'billing_action' | 'legal_view' | 'legal_action' | 'legal_accept' | 'sri_view' | 'sri_action' | 'impersonation_start' | 'impersonation_view' | 'impersonation_end';

export function requestMeta(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return {
    ip: forwarded || request.headers.get('x-real-ip') || null,
    userAgent: request.headers.get('user-agent')?.slice(0, 500) || null,
  };
}

/**
 * Bitácora append-only: esta app solo crea documentos en internal_audit_logs.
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
  await adminDb().collection('internal_audit_logs').add({
    action: input.action,
    result: input.result,
    uid: input.uid ?? null,
    email: input.email ? input.email.trim().toLowerCase() : null,
    role: input.role ?? null,
    reason: input.reason ?? null,
    target: input.target ?? null,
    ip: meta.ip,
    userAgent: meta.userAgent,
    createdAt: serverTimestamp(),
    source: 'apps/admin',
  });
}
