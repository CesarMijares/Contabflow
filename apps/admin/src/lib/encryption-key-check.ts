import 'server-only';
import { adminDb } from './firebase-admin';
import { decryptMfaSecret, MfaKeyMismatchError } from './totp';

/**
 * Lee el testigo que registra ContabFlow en `platform_config/encryption_key_canary`
 * (src/lib/encryption-key-check.ts de la app de clientes). Si esta app no lo puede descifrar,
 * su FIRMA_ENCRYPTION_KEY es distinta y nadie podrá entrar con el código de su app de autenticación.
 * Esta app nunca crea el testigo: solo lo lee.
 */
export const CANARY_TEXT = 'contabflow-encryption-canary-v1';

export type EncryptionKeyStatus = 'ok' | 'no_coincide' | 'sin_registrar' | 'sin_clave' | 'no_verificado';

export async function checkEncryptionKey(): Promise<EncryptionKeyStatus> {
  if (!process.env.FIRMA_ENCRYPTION_KEY?.trim()) return 'sin_clave';
  try {
    const snap = await adminDb().collection('platform_config').doc('encryption_key_canary').get();
    const stored = snap.exists ? String(snap.data()?.value ?? '') : '';
    if (!stored) return 'sin_registrar';
    return decryptMfaSecret(stored) === CANARY_TEXT ? 'ok' : 'no_coincide';
  } catch (error) {
    if (error instanceof MfaKeyMismatchError) return 'no_coincide';
    console.error('[clave-cifrado] no se pudo comprobar el testigo', error);
    return 'no_verificado';
  }
}

export function isUnhealthy(status: EncryptionKeyStatus, vercelEnv = process.env.VERCEL_ENV) {
  return status === 'no_coincide' || (status === 'sin_clave' && vercelEnv === 'production');
}
