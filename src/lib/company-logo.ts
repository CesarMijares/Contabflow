import { get } from '@vercel/blob';
import { PDFDocument } from 'pdf-lib';
import { adminDb } from '@/lib/firebase-admin';

/**
 * Logo del emisor para el RIDE.
 *
 * Se guarda en Firestore (companies/{id}/config/logo_emisor, solo servidor) para no
 * depender de Vercel Blob. Los logos subidos antes siguen leyéndose desde Blob.
 * Si el logo falta o no se puede leer, el RIDE se genera igual, sin logo.
 */

export const FIRESTORE_LOGO_MARKER = 'firestore:logo_emisor';
export const MAX_LOGO_BYTES = 100 * 1024;

export type LogoImage = { bytes: Uint8Array; type: 'png' | 'jpg' };

export const logoDoc = (companyId: string) =>
  adminDb.collection('companies').doc(companyId).collection('config').doc('logo_emisor');

/** Tipo real por los primeros bytes (no por la extensión ni el Content-Type). */
export function detectImageType(bytes: Uint8Array): 'png' | 'jpg' | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}

/** Valida tamaño, formato y que el PDF pueda incrustarlo. Lanza un error con mensaje para el usuario. */
export async function validateLogo(bytes: Uint8Array): Promise<'png' | 'jpg'> {
  if (!bytes.length) throw new Error('El archivo del logo está vacío.');
  if (bytes.length > MAX_LOGO_BYTES) throw new Error('El logo debe pesar 100 KB o menos.');
  const type = detectImageType(bytes);
  if (!type) throw new Error('El logo debe ser una imagen PNG o JPG.');
  try {
    const pdf = await PDFDocument.create();
    if (type === 'png') await pdf.embedPng(bytes);
    else await pdf.embedJpg(bytes);
  } catch {
    throw new Error('No se pudo leer la imagen del logo. Expórtala de nuevo como PNG o JPG.');
  }
  return type;
}

export async function saveCompanyLogo(companyId: string, bytes: Uint8Array, uid: string) {
  const type = await validateLogo(bytes);
  await logoDoc(companyId).set({
    data: Buffer.from(bytes).toString('base64'),
    type,
    size: bytes.length,
    updatedAt: new Date().toISOString(),
    updatedBy: uid,
  });
  await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('config')
    .doc('perfil_firma')
    .set({ logo_pathname: FIRESTORE_LOGO_MARKER, logo_url: '' }, { merge: true });
  return type;
}

export async function deleteCompanyLogo(companyId: string) {
  await logoDoc(companyId).delete();
  await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('config')
    .doc('perfil_firma')
    .set({ logo_pathname: '', logo_url: '' }, { merge: true });
}

/** Logo actual de la empresa, o null si no hay o no se puede leer. */
export async function readCompanyLogo(companyId: string, logoPathname?: unknown): Promise<LogoImage | null> {
  const pathname = String(logoPathname ?? '');
  try {
    if (pathname === FIRESTORE_LOGO_MARKER) {
      const data = (await logoDoc(companyId).get()).data();
      if (typeof data?.data !== 'string') return null;
      const bytes = new Uint8Array(Buffer.from(data.data, 'base64'));
      const type = detectImageType(bytes);
      return type ? { bytes, type } : null;
    }
    // Logos antiguos en Vercel Blob, solo si están bajo la carpeta de la empresa.
    if (pathname && pathname.startsWith(`company-assets/${companyId}/`)) {
      const result = await get(pathname, { access: 'private' });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      const bytes = new Uint8Array(await new Response(result.stream).arrayBuffer());
      if (bytes.length > MAX_LOGO_BYTES) return null;
      const type = detectImageType(bytes);
      return type ? { bytes, type } : null;
    }
  } catch (error) {
    console.warn('No se pudo leer el logo del emisor:', (error as Error).message);
  }
  return null;
}
