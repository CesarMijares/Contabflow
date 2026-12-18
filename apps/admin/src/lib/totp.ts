import 'server-only';
import { createDecipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Compatibilidad con la verificación en dos pasos que ya usa ContabFlow:
 * TOTP RFC 6238 (SHA-1, 30 s, 6 dígitos), secreto cifrado AES-256-GCM en
 * users/{uid}/private/mfa y códigos de recuperación guardados como hash.
 * El enrolamiento sigue haciéndose en la app principal; aquí solo se verifica.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input: string) {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function totpAt(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const binary = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(binary).padStart(6, '0');
}

export function verifyTotp(secret: string, code: string, lastUsedStep = -1, now = Date.now()) {
  const normalized = String(code || '').replace(/\D/g, '');
  if (normalized.length !== 6) return { ok: false as const };
  const step = Math.floor(now / 1000 / 30);
  for (const candidate of [step - 1, step, step + 1]) {
    if (candidate <= lastUsedStep) continue;
    if (timingSafeEqual(Buffer.from(totpAt(secret, candidate)), Buffer.from(normalized))) {
      return { ok: true as const, step: candidate };
    }
  }
  return { ok: false as const };
}

export function hashRecoveryCode(code: string) {
  return createHash('sha256').update(String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
}

/** La clave FIRMA_ENCRYPTION_KEY de esta app no es la que usó ContabFlow para cifrar. */
export class MfaKeyMismatchError extends Error {
  constructor() {
    super('La clave de cifrado de la app interna no coincide con la de ContabFlow.');
    this.name = 'MfaKeyMismatchError';
  }
}

export function decryptMfaSecret(stored: string) {
  const prefix = 'enc:v1:';
  if (!stored.startsWith(prefix)) throw new Error('El secreto MFA no tiene el formato esperado.');
  const [ivPart, tagPart, dataPart] = stored.slice(prefix.length).split(':');
  if (!ivPart || !tagPart || dataPart === undefined) throw new Error('El secreto MFA está incompleto.');
  // Misma regla que la app de clientes: clave actual y, si no sirve, FIRMA_ENCRYPTION_KEY_ANTERIOR.
  const actual = process.env.FIRMA_ENCRYPTION_KEY?.trim();
  if (!actual) throw new Error('Falta FIRMA_ENCRYPTION_KEY en el servidor.');
  const anterior = process.env.FIRMA_ENCRYPTION_KEY_ANTERIOR?.trim();
  for (const raw of anterior && anterior !== actual ? [actual, anterior] : [actual]) {
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error('FIRMA_ENCRYPTION_KEY debe ser de 32 bytes en base64.');
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64url'));
      decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      // probar la siguiente clave
    }
  }
  console.error('[clave-cifrado] Ninguna clave de la app interna descifra el secreto (FIRMA_ENCRYPTION_KEY / _ANTERIOR).');
  throw new MfaKeyMismatchError();
}
