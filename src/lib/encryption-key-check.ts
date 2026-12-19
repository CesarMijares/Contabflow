/**
 * Testigo de la clave de cifrado (FIRMA_ENCRYPTION_KEY).
 *
 * Con esa clave se cifran el secreto de la verificación en dos pasos y la contraseña de la firma .p12.
 * Si alguien la cambia en Vercel (o la app interna usa otra), nada falla al desplegar: falla después,
 * cuando un usuario intenta entrar o firmar. Este testigo lo detecta antes:
 *
 * - `platform_config/encryption_key_canary` guarda un texto fijo cifrado con la clave.
 * - /api/health lo descifra. Si no puede → `no_coincide` y responde 503, y el monitor de Better Stack avisa.
 * - Si el testigo no existe, lo crea con la clave actual (`registrada`). Por eso esta versión debe
 *   desplegarse con la clave CORRECTA ya puesta; si se registró con una equivocada, borrar el documento
 *   y volver a abrir /api/health después de corregir la clave.
 *
 * La app interna (apps/admin) lee el mismo testigo, así que también detecta si usa otra clave.
 * No se expone la clave ni una huella de ella.
 */
import { adminDb } from '@/lib/firebase-admin';
import { decryptSecret, encryptSecret, EncryptionKeyMismatchError } from '@/lib/secret-box';

export const CANARY_PATH = { collection: 'platform_config', doc: 'encryption_key_canary' } as const;
export const CANARY_TEXT = 'contabflow-encryption-canary-v1';

export type EncryptionKeyStatus = 'ok' | 'registrada' | 'no_coincide' | 'sin_clave' | 'no_verificado';

const CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; value: EncryptionKeyStatus } | null = null;

export function resetEncryptionKeyCheckCache() {
  cache = null;
}

/** Estados que deben poner /api/health en rojo. Sin clave solo cuenta en producción. */
export function isUnhealthy(status: EncryptionKeyStatus, vercelEnv = process.env.VERCEL_ENV) {
  return status === 'no_coincide' || (status === 'sin_clave' && vercelEnv === 'production');
}

export async function checkEncryptionKey(): Promise<EncryptionKeyStatus> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const value = await computeStatus();
  // No se guarda en caché un fallo de lectura: se reintenta en la siguiente consulta.
  if (value !== 'no_verificado') cache = { at: Date.now(), value };
  return value;
}

async function computeStatus(): Promise<EncryptionKeyStatus> {
  if (!process.env.FIRMA_ENCRYPTION_KEY?.trim()) return 'sin_clave';
  const ref = adminDb.collection(CANARY_PATH.collection).doc(CANARY_PATH.doc);
  try {
    const snap = await ref.get();
    const stored = snap.exists ? String(snap.data()?.value ?? '') : '';
    if (!stored) {
      await ref.set({ value: encryptSecret(CANARY_TEXT), createdAt: new Date().toISOString() });
      return 'registrada';
    }
    return decryptSecret(stored) === CANARY_TEXT ? 'ok' : 'no_coincide';
  } catch (error) {
    if (error instanceof EncryptionKeyMismatchError) return 'no_coincide';
    console.error('[clave-cifrado] no se pudo comprobar el testigo', error);
    return 'no_verificado';
  }
}
