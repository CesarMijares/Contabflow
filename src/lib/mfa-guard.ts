import { createHash } from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';
import { encryptSecret, EncryptionKeyMismatchError, readSecret } from '@/lib/secret-box';
import { supportContact } from '@/lib/support';
import { HttpError } from '@/lib/http-error';
import { generateRecoveryCodes, hashRecoveryCode, verifyTotp } from '@/lib/totp';

/**
 * Verificación en dos pasos (TOTP) para dueños y administradores de empresa y de la plataforma.
 *
 * - Obligatoria si el usuario es dueño (owner) o administrador (admin) de alguna empresa, o administrador del panel (M-03).
 * - Opcional para el resto; si alguien la activa, se le exige igual.
 * - Se valida por SESIÓN (users/{uid}/sessions/{id}.mfaVerifiedAt) y vence a las MFA_SESSION_HOURS.
 * - El secreto se guarda cifrado (secret-box) en users/{uid}/private/mfa, fuera del perfil.
 *
 * Desactivar en un entorno: MFA_ENFORCE=false (solo para emergencias; no hacerlo en producción).
 */
export const MFA_SESSION_HOURS = 12;
const CACHE_MS = 60_000;

type DecodedLike = { uid: string; email?: string; email_verified?: boolean };
type MfaDoc = {
  enabled?: boolean;
  secret?: string;
  pendingSecret?: string;
  lastUsedStep?: number;
  recoveryHashes?: string[];
  enabledAt?: unknown;
};

const mfaRef = (uid: string) => adminDb.collection('users').doc(uid).collection('private').doc('mfa');
const sessionRef = (uid: string, sessionId: string) =>
  adminDb.collection('users').doc(uid).collection('sessions').doc(sessionId);

const requirementCache = new Map<string, { value: { required: boolean; enabled: boolean }; until: number }>();
const verifiedCache = new Map<string, number>();

export function clearMfaCache(uid?: string) {
  if (!uid) {
    requirementCache.clear();
    verifiedCache.clear();
    return;
  }
  requirementCache.delete(uid);
  for (const key of verifiedCache.keys()) if (key.startsWith(`${uid}:`)) verifiedCache.delete(key);
}

export async function getMfaDoc(uid: string): Promise<MfaDoc> {
  const snap = await mfaRef(uid).get();
  return (snap.exists ? snap.data() : {}) as MfaDoc;
}

/** ¿Debe este usuario usar verificación en dos pasos? (dueño/admin de alguna empresa o admin de plataforma) */
export async function isMfaRequired(decoded: DecodedLike) {
  if (isAdminPanelUser({ email: decoded.email, emailVerified: decoded.email_verified })) return true;
  const userSnap = await adminDb.collection('users').doc(decoded.uid).get();
  const profile = (userSnap.data() || {}) as Record<string, any>;
  if (profile.adminPanelAccess === true || profile.isAdmin === true || profile.isSuperAdmin === true) return true;
  const companyIds: string[] = Array.isArray(profile.companyIds) ? profile.companyIds.map(String) : [];
  if (profile.activeCompanyId && !companyIds.includes(String(profile.activeCompanyId))) {
    companyIds.push(String(profile.activeCompanyId));
  }
  const memberships = await Promise.all(
    companyIds.slice(0, 20).map((id) => adminDb.collection('companies').doc(id).collection('users').doc(decoded.uid).get())
  );
  return memberships.some((m) => {
    if (!m.exists) return false;
    const role = String(m.data()?.role || '').trim().toLowerCase();
    return role === 'owner' || role === 'admin';
  });
}

async function getRequirement(decoded: DecodedLike) {
  const cached = requirementCache.get(decoded.uid);
  if (cached && cached.until > Date.now()) return cached.value;
  const [required, doc] = await Promise.all([isMfaRequired(decoded), getMfaDoc(decoded.uid)]);
  const value = { required, enabled: doc.enabled === true };
  requirementCache.set(decoded.uid, { value, until: Date.now() + CACHE_MS });
  return value;
}

function toMillis(value: any) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return Number(value) || 0;
}

/** Lanza 401 MFA_REQUIRED o 403 MFA_ENROLL_REQUIRED si la sesión no cumple. */
export async function enforceMfa(decoded: DecodedLike, sessionId: string | null) {
  if (process.env.MFA_ENFORCE === 'false') return;
  const { required, enabled } = await getRequirement(decoded);
  if (!required && !enabled) return;

  if (!enabled) {
    throw new HttpError(
      'Tu cuenta debe activar la verificación en dos pasos para continuar.',
      403,
      'MFA_ENROLL_REQUIRED'
    );
  }

  const sid = String(sessionId || '').trim();
  if (!sid) throw new HttpError('Ingresa el código de verificación en dos pasos.', 401, 'MFA_REQUIRED');

  const key = `${decoded.uid}:${sid}`;
  const cachedUntil = verifiedCache.get(key);
  if (cachedUntil && cachedUntil > Date.now()) return;

  const snap = await sessionRef(decoded.uid, sid).get();
  const session = (snap.data() || {}) as Record<string, any>;
  const verifiedAt = toMillis(session.mfaVerifiedAt);
  const validUntil = verifiedAt + MFA_SESSION_HOURS * 3600_000;
  if (!snap.exists || String(session.status || 'active') !== 'active' || !verifiedAt || validUntil < Date.now()) {
    throw new HttpError('Ingresa el código de verificación en dos pasos.', 401, 'MFA_REQUIRED');
  }
  verifiedCache.set(key, Math.min(validUntil, Date.now() + CACHE_MS));
}

/** Usado por el wrapper de verifyIdToken: correo verificado + 2FA de la sesión en curso. */
export async function enforceMfaForCurrentRequest(decoded: DecodedLike) {
  // Sin correo verificado no se usa ninguna ruta de datos (evita que alguien registre un correo
  // ajeno y luego sea agregado a una empresa por invitación). Las rutas de perfil, sesiones y
  // 2FA usan rawAdminAuth y quedan disponibles para completar la verificación.
  if (decoded.email_verified !== true && process.env.EMAIL_VERIFICATION_ENFORCE !== 'false') {
    throw new HttpError('Confirma tu correo para continuar.', 403, 'EMAIL_NOT_VERIFIED');
  }
  let sessionId: string | null = null;
  try {
    const { headers } = await import('next/headers');
    sessionId = (await headers()).get('x-contabflow-session-id');
  } catch {
    // Fuera de una petición (scripts, pruebas sin contexto): no aplica.
    const testHeaders = (globalThis as any).__contabflowTestHeaders as Headers | undefined;
    if (!testHeaders) return;
    sessionId = testHeaders.get('x-contabflow-session-id');
  }
  // Sesión activa en TODAS las rutas de datos: cerrar sesión en otro dispositivo o revocarla
  // desde Seguridad deja de servir el token al instante (≤30 s por caché).
  if (process.env.SESSION_ENFORCE !== 'false') {
    const { assertActiveSession } = await import('@/lib/session-guard');
    await assertActiveSession(decoded.uid, sessionId);
  }
  await enforceMfa(decoded, sessionId);
}

// ---------- Enrolamiento y verificación ----------

export async function startEnrollment(uid: string, secret: string) {
  await mfaRef(uid).set({ pendingSecret: encryptSecret(secret), pendingAt: Timestamp.now() }, { merge: true });
}

export async function confirmEnrollment(uid: string, code: string, sessionId: string | null) {
  const doc = await getMfaDoc(uid);
  if (!doc.pendingSecret) throw new HttpError('Primero genera el código QR.', 400, 'MFA_NO_PENDING');
  const secret = readTotpSecret(doc.pendingSecret);
  const check = verifyTotp(secret, code);
  if (!check.ok) throw new HttpError('El código no es válido. Revisa la hora del teléfono e intenta de nuevo.', 400, 'MFA_BAD_CODE');
  const recoveryCodes = generateRecoveryCodes();
  await mfaRef(uid).set({
    enabled: true,
    secret: encryptSecret(secret),
    lastUsedStep: check.step,
    recoveryHashes: recoveryCodes.map(hashRecoveryCode),
    enabledAt: Timestamp.now(),
  });
  if (sessionId) await markSessionVerified(uid, sessionId);
  clearMfaCache(uid);
  return recoveryCodes;
}

export const MFA_SECRET_UNREADABLE = 'MFA_SECRET_UNREADABLE';

/** Descifra el secreto TOTP; si la clave del servidor cambió, responde con un mensaje claro (no el de Node). */
function readTotpSecret(stored: string) {
  return readTotpSecretDetailed(stored).plain;
}

function readTotpSecretDetailed(stored: string) {
  try {
    return readSecret(stored);
  } catch (error) {
    if (error instanceof EncryptionKeyMismatchError) {
      throw new HttpError(
        `No pudimos leer tu verificación en dos pasos por un problema del servidor, no de tu código. Usa «Perdí el teléfono: usar un código de recuperación» o escribe a ${supportContact().email}.`,
        503,
        MFA_SECRET_UNREADABLE
      );
    }
    throw error;
  }
}

export async function markSessionVerified(uid: string, sessionId: string) {
  await sessionRef(uid, sessionId).set({ mfaVerifiedAt: Timestamp.now() }, { merge: true });
  clearMfaCache(uid);
}

/** Verifica un código TOTP o de recuperación. Devuelve qué se usó y cuántos códigos de recuperación quedan. */
export async function verifySecondFactor(uid: string, code: string) {
  const ref = mfaRef(uid);
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const doc = (snap.data() || {}) as MfaDoc;
    if (!doc.enabled || !doc.secret) throw new HttpError('La verificación en dos pasos no está activa.', 400, 'MFA_NOT_ENABLED');
    const clean = String(code || '').trim();
    if (/^\d{6}$/.test(clean.replace(/\s/g, ''))) {
      const leido = readTotpSecretDetailed(doc.secret);
      const check = verifyTotp(leido.plain, clean, Number(doc.lastUsedStep ?? -1));
      if (!check.ok) throw new HttpError('Código incorrecto o ya usado.', 400, 'MFA_BAD_CODE');
      // Si se leyó con la clave anterior, se guarda de nuevo con la actual (migración al entrar).
      tx.set(ref, { lastUsedStep: check.step, ...(leido.usedPrevious ? { secret: encryptSecret(leido.plain) } : {}) }, { merge: true });
      return { method: 'totp' as const, recoveryLeft: (doc.recoveryHashes || []).length };
    }
    const hash = hashRecoveryCode(clean);
    const hashes = doc.recoveryHashes || [];
    if (!hashes.includes(hash)) throw new HttpError('Código incorrecto o ya usado.', 400, 'MFA_BAD_CODE');
    const remaining = hashes.filter((h) => h !== hash);
    tx.set(ref, { recoveryHashes: remaining }, { merge: true });
    return { method: 'recovery' as const, recoveryLeft: remaining.length };
  });
}

export async function regenerateRecoveryCodes(uid: string) {
  const codes = generateRecoveryCodes();
  await mfaRef(uid).set({ recoveryHashes: codes.map(hashRecoveryCode) }, { merge: true });
  return codes;
}

export async function disableMfa(uid: string) {
  await mfaRef(uid).delete();
  clearMfaCache(uid);
}

/** M-10: ¿esta sesión aún debe pasar el dos pasos antes de entrar? Para la compuerta del login. */
export async function isMfaPendingForSession(decoded: DecodedLike, sessionId: string | null, deviceId?: string | null) {
  if (process.env.MFA_ENFORCE === 'false') return false;
  const { required, enabled } = await getRequirement(decoded);
  if (!required && !enabled) return false;
  if (!enabled) return true;
  if (deviceId && (await isTrustedDevice(decoded.uid, deviceId).catch(() => false))) {
    // Dispositivo confiable: la sesión nueva nace verificada.
    const sid0 = String(sessionId || '').trim();
    if (sid0) await markSessionVerified(decoded.uid, sid0).catch(() => undefined);
    return false;
  }
  const sid = String(sessionId || '').trim();
  if (!sid) return true;
  const snap = await sessionRef(decoded.uid, sid).get();
  const session = (snap.data() || {}) as Record<string, any>;
  const verifiedAt = toMillis(session.mfaVerifiedAt);
  const validUntil = verifiedAt + MFA_SESSION_HOURS * 3600_000;
  return !snap.exists || String(session.status || 'active') !== 'active' || !verifiedAt || validUntil < Date.now();
}

/** M-14: dispositivo confiable por 30 días (solo tras verificar el código). */
export const TRUSTED_DEVICE_DAYS = 30;

function trustedDeviceRef(uid: string, deviceId: string) {
  const hash = createHash('sha256').update(deviceId).digest('hex');
  return adminDb.collection('users').doc(uid).collection('trustedDevices').doc(hash);
}

export async function trustDevice(uid: string, deviceId: string | null) {
  const id = String(deviceId || '').trim();
  if (id.length < 16) return false;
  await trustedDeviceRef(uid, id).set(
    {
      trustedAt: new Date(),
      expiresAt: new Date(Date.now() + TRUSTED_DEVICE_DAYS * 24 * 60 * 60 * 1000),
    },
    { merge: true }
  );
  return true;
}

export async function isTrustedDevice(uid: string, deviceId: string | null) {
  const id = String(deviceId || '').trim();
  if (id.length < 16) return false;
  const snap = await trustedDeviceRef(uid, id).get();
  if (!snap.exists) return false;
  return toMillis(snap.data()?.expiresAt) > Date.now();
}
