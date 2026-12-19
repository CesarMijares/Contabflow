import 'server-only';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminDb } from './firebase-admin';
import { evaluateAccess, parseInternalRole, type InternalRole } from './access';
import { decryptMfaSecret, hashRecoveryCode, MfaKeyMismatchError, verifyTotp } from './totp';

export type InternalActor = {
  uid: string;
  email: string;
  role: InternalRole;
  roleSource: 'internal_users' | 'custom_claim';
};

export class AccessError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 403,
  ) {
    super(message);
  }
}

const MESSAGES: Record<string, string> = {
  EMAIL_NOT_VERIFIED: 'Confirma tu correo para continuar.',
  DOMAIN_NOT_ALLOWED: 'Este correo no pertenece a un dominio interno permitido.',
  ROLE_REQUIRED: 'Tu cuenta no tiene un rol interno asignado.',
  MFA_ENROLL_REQUIRED: 'Activa la verificación en dos pasos en ContabFlow antes de entrar a la app interna.',
  MFA_REQUIRED: 'Ingresa el código de verificación en dos pasos.',
  MFA_BAD_CODE: 'Código incorrecto o ya usado.',
  MFA_SECRET_UNREADABLE:
    'No pudimos leer tu verificación en dos pasos: la clave de cifrado de este servidor no coincide con la de ContabFlow. Usa un código de recuperación y avisa al equipo técnico.',
};

async function resolveRole(decoded: DecodedIdToken) {
  const snap = await adminDb().collection('internal_users').doc(decoded.uid).get();
  if (snap.exists) {
    const data = snap.data() || {};
    if (data.active === false) return { role: null, source: 'internal_users' as const };
    return { role: parseInternalRole(data.role), source: 'internal_users' as const };
  }
  return { role: parseInternalRole(decoded.internalRole), source: 'custom_claim' as const };
}

async function mfaDoc(uid: string) {
  const snap = await adminDb().collection('users').doc(uid).collection('private').doc('mfa').get();
  return (snap.exists ? snap.data() : {}) as {
    enabled?: boolean;
    secret?: string;
    lastUsedStep?: number;
    recoveryHashes?: string[];
  };
}

/** Verifica el segundo factor existente y consume el código (anti-reutilización). */
async function verifyAndConsumeSecondFactor(uid: string, code: string) {
  const ref = adminDb().collection('users').doc(uid).collection('private').doc('mfa');
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const doc = (snap.data() || {}) as Awaited<ReturnType<typeof mfaDoc>>;
    if (!doc.enabled || !doc.secret) throw new AccessError('MFA_ENROLL_REQUIRED', MESSAGES.MFA_ENROLL_REQUIRED);
    const clean = String(code || '').trim();
    if (/^\d{6}$/.test(clean.replace(/\s/g, ''))) {
      let secret: string;
      try {
        secret = decryptMfaSecret(doc.secret);
      } catch (error) {
        if (error instanceof MfaKeyMismatchError) throw new AccessError('MFA_SECRET_UNREADABLE', MESSAGES.MFA_SECRET_UNREADABLE, 503);
        throw error;
      }
      const check = verifyTotp(secret, clean, Number(doc.lastUsedStep ?? -1));
      if (!check.ok) throw new AccessError('MFA_BAD_CODE', MESSAGES.MFA_BAD_CODE, 401);
      tx.set(ref, { lastUsedStep: check.step }, { merge: true });
      return;
    }
    const hash = hashRecoveryCode(clean);
    const hashes = doc.recoveryHashes || [];
    if (!hashes.includes(hash)) throw new AccessError('MFA_BAD_CODE', MESSAGES.MFA_BAD_CODE, 401);
    tx.set(ref, { recoveryHashes: hashes.filter((item) => item !== hash) }, { merge: true });
  });
}

/**
 * Autorización completa para crear sesión: correo verificado + dominio +
 * rol interno + TOTP/recovery del mecanismo actual de ContabFlow.
 */
export async function authorizeLogin(decoded: DecodedIdToken, code: string): Promise<InternalActor> {
  const [{ role, source }, mfa] = await Promise.all([resolveRole(decoded), mfaDoc(decoded.uid)]);
  const decision = evaluateAccess({
    email: decoded.email,
    emailVerified: decoded.email_verified,
    role,
    mfaEnabled: mfa.enabled === true,
    mfaVerified: Boolean(String(code || '').trim()),
  });
  if (!decision.ok) {
    throw new AccessError(decision.code, MESSAGES[decision.code], decision.code === 'MFA_REQUIRED' ? 401 : 403);
  }
  await verifyAndConsumeSecondFactor(decoded.uid, code);
  return {
    uid: decoded.uid,
    email: String(decoded.email).trim().toLowerCase(),
    role: decision.role,
    roleSource: source,
  };
}

/** Revalida dominio y rol en cada lectura de sesión (revocación efectiva). */
export async function authorizeSession(decoded: DecodedIdToken): Promise<InternalActor> {
  const { role, source } = await resolveRole(decoded);
  const decision = evaluateAccess({
    email: decoded.email,
    emailVerified: decoded.email_verified,
    role,
    mfaEnabled: true,
    mfaVerified: true,
  });
  if (!decision.ok) throw new AccessError(decision.code, MESSAGES[decision.code]);
  return {
    uid: decoded.uid,
    email: String(decoded.email).trim().toLowerCase(),
    role: decision.role,
    roleSource: source,
  };
}
