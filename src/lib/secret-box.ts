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

function getKey(): Buffer {
  const raw = process.env[KEY_ENV]?.trim();
  if (!raw) {
    throw new Error(
      `Falta la variable de entorno ${KEY_ENV}. Configúrala en Vercel antes de guardar o usar la firma electrónica.`
    );
  }
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error(`${KEY_ENV} debe ser una clave de 32 bytes codificada en base64.`);
  }
  return key;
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

export function decryptSecret(stored: string): string {
  if (!isEncryptedSecret(stored)) {
    throw new Error('El secreto no está cifrado con el formato esperado.');
  }
  const [ivPart, tagPart, dataPart] = stored.slice(PREFIX.length).split(':');
  if (!ivPart || !tagPart || dataPart === undefined) {
    throw new Error('El secreto cifrado está incompleto.');
  }
  const decipher = createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  try {
    return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    // AES-GCM: la etiqueta de autenticación no cuadra → clave distinta (o dato alterado).
    console.error('[clave-cifrado] FIRMA_ENCRYPTION_KEY no coincide con la usada para cifrar este dato.');
    throw new EncryptionKeyMismatchError();
  }
}
