import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Cifrado simétrico para secretos que deben guardarse en Firestore
 * (por ejemplo, la contraseña del certificado .p12 de firma electrónica).
 *
 * - Algoritmo: AES-256-GCM (confidencialidad + integridad).
 * - Clave: variable de entorno FIRMA_ENCRYPTION_KEY, 32 bytes en base64.
 *   Generarla con:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 * - Formato guardado: "enc:v1:<iv>:<tag>:<cifrado>" (cada parte en base64url).
 *
 * La clave nunca se guarda en el código ni en la base de datos.
 *
 * Rotación / claves mezcladas: si FIRMA_ENCRYPTION_KEY_ANTERIOR tiene otra clave, se usa solo para
 * DESCIFRAR lo que se guardó con ella (siempre se cifra con la actual). `readSecret` avisa con
 * `usedPrevious` para que quien lo lea vuelva a guardarlo con la clave actual; cuando ya no quede
 * nada con la anterior, se quita la variable.
 */

const PREFIX = 'enc:v1:';

/**
 * El dato existe pero no se puede descifrar con la clave actual: FIRMA_ENCRYPTION_KEY cambió desde
 * que se guardó (o la app interna usa otra). El mensaje no expone detalles de Node ni de la clave.
 */
export class EncryptionKeyMismatchError extends Error {
  readonly code = 'ENCRYPTION_KEY_MISMATCH';
  constructor() {
    super('No se pudo leer un dato cifrado: la clave de cifrado del servidor no coincide con la que se usó al guardarlo.');
    this.name = 'EncryptionKeyMismatchError';
  }
}
const KEY_ENV = 'FIRMA_ENCRYPTION_KEY';
const PREVIOUS_KEY_ENV = 'FIRMA_ENCRYPTION_KEY_ANTERIOR';

function parseKey(raw: string, name: string): Buffer {
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error(`${name} debe ser una clave de 32 bytes codificada en base64.`);
  return key;
}

/** Clave anterior, solo para descifrar. Nula si no está o es igual a la actual. */
function getPreviousKey(): Buffer | null {
  const raw = process.env[PREVIOUS_KEY_ENV]?.trim();
  if (!raw || raw === process.env[KEY_ENV]?.trim()) return null;
  return parseKey(raw, PREVIOUS_KEY_ENV);
}

function getKey(): Buffer {
  const raw = process.env[KEY_ENV]?.trim();
  if (!raw) {
    throw new Error(
      `Falta la variable de entorno ${KEY_ENV}. Configúrala en Vercel antes de guardar o usar la firma electrónica.`
    );
  }
  return parseKey(raw, KEY_ENV);
}

export function isEncryptedSecret(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptSecret(plain: string): string {
  const key = getKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function tryDecrypt(key: Buffer, iv: string, tag: string, data: string): string | null {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    // AES-GCM: la etiqueta de autenticación no cuadra → clave distinta (o dato alterado).
    return null;
  }
}

/**
 * Descifra con la clave actual y, si no sirve, con FIRMA_ENCRYPTION_KEY_ANTERIOR.
 * `usedPrevious: true` → conviene volver a guardar el valor con `encryptSecret` (clave actual).
 */
export function readSecret(stored: string): { plain: string; usedPrevious: boolean } {
  if (!isEncryptedSecret(stored)) {
    throw new Error('El secreto no está cifrado con el formato esperado.');
  }
  const [ivPart, tagPart, dataPart] = stored.slice(PREFIX.length).split(':');
  if (!ivPart || !tagPart || dataPart === undefined) {
    throw new Error('El secreto cifrado está incompleto.');
  }
  const actual = tryDecrypt(getKey(), ivPart, tagPart, dataPart);
  if (actual !== null) return { plain: actual, usedPrevious: false };
  const previous = getPreviousKey();
  const anterior = previous ? tryDecrypt(previous, ivPart, tagPart, dataPart) : null;
  if (anterior !== null) return { plain: anterior, usedPrevious: true };
  console.error('[clave-cifrado] Ni FIRMA_ENCRYPTION_KEY ni FIRMA_ENCRYPTION_KEY_ANTERIOR descifran este dato.');
  throw new EncryptionKeyMismatchError();
}

export function decryptSecret(stored: string): string {
  return readSecret(stored).plain;
}
