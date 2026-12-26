export const INTERNAL_ROLES = ['superadmin', 'soporte', 'operaciones', 'lectura'] as const;
export type InternalRole = (typeof INTERNAL_ROLES)[number];

export const INTERNAL_PERMISSIONS = [
  'panel:view',
  'empresas:view',
  'soporte:view',
  'soporte:reply',
  'billing:view',
  'billing:write',
  'legal:view',
  'legal:manage',
  'sri:view',
  'sri:retry',
  'auditoria:view',
  'equipo:manage',
  'impersonacion:use',
  'uso:view',
  'cuentas:view',
  'cuentas:manage',
  'ruta:view',
  'mfa:reset',
] as const;
export type InternalPermission = (typeof INTERNAL_PERMISSIONS)[number];

const MATRIX: Record<InternalRole, readonly InternalPermission[]> = {
  superadmin: INTERNAL_PERMISSIONS,
  soporte: ['panel:view', 'empresas:view', 'soporte:view', 'soporte:reply', 'sri:view', 'impersonacion:use', 'uso:view'],
  operaciones: [
    'panel:view',
    'empresas:view',
    'billing:view',
    'billing:write',
    'legal:view',
    'legal:manage',
    'sri:view',
    'sri:retry',
    'impersonacion:use',
    'auditoria:view',
    'uso:view',
    'cuentas:view',
    'cuentas:manage',
  ],
  lectura: ['panel:view', 'empresas:view', 'soporte:view', 'billing:view', 'legal:view', 'sri:view', 'auditoria:view', 'uso:view', 'cuentas:view'],
};

export function parseInternalRole(value: unknown): InternalRole | null {
  const role = String(value ?? '').trim().toLowerCase();
  return (INTERNAL_ROLES as readonly string[]).includes(role) ? (role as InternalRole) : null;
}

export function permissionsForRole(role: InternalRole): readonly InternalPermission[] {
  return MATRIX[role];
}

export function can(role: InternalRole | null | undefined, permission: InternalPermission): boolean {
  return Boolean(role && MATRIX[role].includes(permission));
}

export function parseAllowedDomains(raw = process.env.INTERNAL_ALLOWED_DOMAINS): string[] {
  const values = String(raw ?? '')
    .split(',')
    .map((domain) => domain.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
  return values.length ? [...new Set(values)] : ['iatalenthub.com'];
}

/** Correos exactos permitidos fuera de los dominios internos (p. ej. el superadmin). */
export function parseAllowedEmails(raw = process.env.INTERNAL_ALLOWED_EMAILS): string[] {
  const values = String(raw ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes('@'));
  return [...new Set(values)];
}

export function isAllowedEmail(
  email: unknown,
  allowedDomains = parseAllowedDomains(),
  allowedEmails = parseAllowedEmails(),
): boolean {
  const value = String(email ?? '').trim().toLowerCase();
  const at = value.lastIndexOf('@');
  if (at <= 0 || at === value.length - 1) return false;
  if (allowedEmails.includes(value)) return true;
  return allowedDomains.includes(value.slice(at + 1));
}

export type AccessDecision =
  | { ok: true; role: InternalRole }
  | { ok: false; code: 'EMAIL_NOT_VERIFIED' | 'DOMAIN_NOT_ALLOWED' | 'ROLE_REQUIRED' | 'MFA_ENROLL_REQUIRED' | 'MFA_REQUIRED' };

export function evaluateAccess(input: {
  email?: string | null;
  emailVerified?: boolean | null;
  role?: unknown;
  mfaEnabled?: boolean;
  mfaVerified?: boolean;
  allowedDomains?: string[];
  allowedEmails?: string[];
}): AccessDecision {
  if (input.emailVerified !== true) return { ok: false, code: 'EMAIL_NOT_VERIFIED' };
  if (!isAllowedEmail(input.email, input.allowedDomains, input.allowedEmails)) return { ok: false, code: 'DOMAIN_NOT_ALLOWED' };
  const role = parseInternalRole(input.role);
  if (!role) return { ok: false, code: 'ROLE_REQUIRED' };
  if (!input.mfaEnabled) return { ok: false, code: 'MFA_ENROLL_REQUIRED' };
  if (!input.mfaVerified) return { ok: false, code: 'MFA_REQUIRED' };
  return { ok: true, role };
}
