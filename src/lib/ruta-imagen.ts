/**
 * Imágenes de la app de ruta (foto de plato y QR de Deuna).
 *
 * Viajan como data URL ya comprimidas en el teléfono y se guardan en
 * Firestore dentro de la empresa (producto o config/qr_deuna), igual que el
 * logo del emisor: así la PWA las muestra sin token de Blob y quedan en la
 * caché offline del bootstrap. Solo las lee quien tiene membresía en la
 * empresa (authorizeRuta); nunca se exponen fuera.
 *
 * El tipo real se detecta por los primeros bytes, no por el data URL
 * declarado. Tope de 350 KB binarios: de sobra para una foto de plato o un
 * QR legible, y lejos del límite de 1 MB por documento de Firestore.
 */

export const MAX_IMAGEN_RUTA_BYTES = 350 * 1024;

export type ImagenRuta = { mime: 'image/png' | 'image/jpeg' | 'image/webp'; bytes: number };

function detectarMime(bytes: Uint8Array): ImagenRuta['mime'] | null {
  const at = (i: number, ...values: number[]) => values.every((v, k) => bytes[i + k] === v);
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

/** Valida un data URL de imagen. Devuelve el tipo real o un mensaje para la usuaria. */
export function validarImagenRuta(raw: unknown): ImagenRuta | { error: string } {
  const s = String(raw ?? '');
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(s);
  if (!m) return { error: 'La imagen debe ser JPG, PNG o WebP.' };
  let bytes: Buffer;
  try {
    bytes = Buffer.from(m[2], 'base64');
  } catch {
    return { error: 'No se pudo leer la imagen. Prueba con otra foto.' };
  }
  if (!bytes.length) return { error: 'La imagen está vacía.' };
  if (bytes.length > MAX_IMAGEN_RUTA_BYTES) {
    return { error: 'La imagen es muy pesada. Prueba con una foto más liviana.' };
  }
  const mime = detectarMime(bytes);
  if (!mime || mime !== m[1]) return { error: 'La imagen debe ser JPG, PNG o WebP.' };
  return { mime, bytes: bytes.length };
}

/**
 * ¿La foto guardada se puede mostrar en la PWA? Data URL propio o URL https
 * estable (las fotos sembradas de la demo viven en ruta.iatalenthub.com).
 * Cualquier otra cosa (pathname de Blob privado, texto suelto) no se sirve.
 */
export function fotoMostrable(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (s.startsWith('data:image/')) return 'error' in validarImagenRuta(s) ? null : s;
  if (/^https:\/\/[^\s]+$/i.test(s) && s.length <= 500) return s;
  return null;
}
