import { adminDb } from '@/lib/firebase-admin';
import {
  FIRESTORE_CERT_MARKER,
  decryptCertificate,
  readPrivateBlob,
} from '@/lib/sri-certificate';

/** Documento server-only con el .p12 cifrado (las reglas de Firestore bloquean el acceso del navegador). */
export const certificateDoc = (companyId: string) =>
  adminDb.collection('companies').doc(companyId).collection('config').doc('firma_certificado');

/**
 * Lee el .p12 de la empresa: desde Firestore (cifrado) o, para configuraciones
 * antiguas, desde Vercel Blob.
 */
export async function readCertificate(companyId: string, pathname: string): Promise<Buffer> {
  if (pathname === FIRESTORE_CERT_MARKER) {
    const snap = await certificateDoc(companyId).get();
    const stored = snap.data()?.p12_cifrado;
    if (typeof stored !== 'string' || !stored) {
      throw new Error('No se encontró el certificado de firma electrónica. Vuelve a cargarlo.');
    }
    return decryptCertificate(stored);
  }
  return readPrivateBlob(pathname);
}
