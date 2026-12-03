import { fechaEcuador } from '@/lib/fecha-ecuador';
import { get } from '@vercel/blob';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '@/lib/secret-box';

/**
 * Carga del certificado .p12 de firma electrónica de una empresa.
 *
 * El .p12 vive en Vercel Blob privado, bajo company-assets/<companyId>/certificado/.
 * La contraseña vive cifrada en companies/<companyId>/config/perfil_firma.certificado_password.
 */

export type StoredFirma = {
  certificado_url?: string;
  certificado_pathname?: string;
  certificado_password?: string;
};

export const certificatePrefix = (companyId: string) => `company-assets/${companyId}/certificado/`;

/**
 * El .p12 nuevo se guarda cifrado en Firestore (companies/<id>/config/firma_certificado),
 * no en Vercel Blob: así no depende del cupo de Blob que comparten otros proyectos.
 * En perfil_firma.certificado_pathname queda este marcador.
 */
export const FIRESTORE_CERT_MARKER = 'firestore:firma_certificado';
export const MAX_P12_BYTES = 64 * 1024;

/** Devuelve el pathname del blob solo si pertenece a la carpeta de certificados de esa empresa. */
export function resolveCertificatePathname(companyId: string, firma: StoredFirma): string | null {
  let pathname = String(firma.certificado_pathname || '').trim();
  if (pathname === FIRESTORE_CERT_MARKER) return FIRESTORE_CERT_MARKER;

  // Configuraciones antiguas solo guardaban la URL interna /api/blob/file?pathname=...
  if (!pathname && firma.certificado_url) {
    try {
      const url = new URL(String(firma.certificado_url), 'http://local');
      pathname = url.searchParams.get('pathname')?.trim() || '';
    } catch {
      pathname = '';
    }
  }

  if (!pathname || pathname.includes('..') || !pathname.startsWith(certificatePrefix(companyId))) {
    return null;
  }
  return pathname;
}

export async function readPrivateBlob(pathname: string): Promise<Buffer> {
  const result = await get(pathname, { access: 'private' });
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw new Error('No se encontró el certificado de firma electrónica. Vuelve a cargarlo.');
  }
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}

/**
 * Devuelve la contraseña en claro, solo en memoria del servidor.
 * Si estaba guardada en texto plano (versiones anteriores), indica que debe re-cifrarse.
 */
export function readCertificatePassword(stored: unknown): { password: string; needsMigration: boolean } {
  const value = typeof stored === 'string' ? stored : '';
  if (!value) {
    return { password: '', needsMigration: false };
  }
  if (isEncryptedSecret(value)) {
    return { password: decryptSecret(value), needsMigration: false };
  }
  return { password: value, needsMigration: true };
}

export { encryptSecret };

/**
 * Comprueba, antes de reservar el secuencial, que el .p12 abre con esa contraseña
 * y que el certificado está vigente. Devuelve la fecha de vencimiento.
 */
export async function assertUsableCertificate(p12: Buffer, password: string, now = new Date()) {
  const forge = (await import('node-forge')).default;
  let cert: import('node-forge').pki.Certificate | undefined;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(p12.toString('binary')));
    const parsed = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
    const bags = parsed.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
    const keyBags = parsed.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? [];
    if (!keyBags.length) {
      throw new Error('sin clave');
    }
    cert = bags.find((bag) => bag.cert)?.cert;
  } catch {
    throw new Error('No se pudo abrir el certificado .p12: revisa la contraseña o vuelve a cargar el archivo.');
  }
  if (!cert) {
    throw new Error('El archivo .p12 no contiene un certificado.');
  }
  if (cert.validity.notAfter < now) {
    throw new Error(
      `El certificado de firma electrónica venció el ${fechaEcuador(cert.validity.notAfter)}. Renuévalo antes de emitir.`
    );
  }
  if (cert.validity.notBefore > now) {
    throw new Error('El certificado de firma electrónica todavía no está vigente.');
  }
  const owner = cert.subject.attributes
    .map((attribute) => `${attribute.shortName ?? attribute.name}=${attribute.value}`)
    .join(', ');
  return { notAfter: cert.validity.notAfter, owner };
}

/** Cifra el .p12 para guardarlo en Firestore (base64 → AES-256-GCM). */
export function encryptCertificate(p12: Buffer) {
  return encryptSecret(p12.toString('base64'));
}

export function decryptCertificate(stored: string) {
  return Buffer.from(decryptSecret(stored), 'base64');
}

/** Valida tamaño, extensión y que el archivo tenga estructura PKCS#12 (sin la contraseña). */
export async function assertP12File(name: string, bytes: Buffer) {
  if (!/\.(p12|pfx)$/i.test(name)) {
    throw new Error('El certificado debe ser un archivo .p12 o .pfx.');
  }
  if (!bytes.length || bytes.length > MAX_P12_BYTES) {
    throw new Error('El archivo no parece un certificado de firma electrónica (tamaño no válido).');
  }
  const forge = (await import('node-forge')).default;
  try {
    forge.asn1.fromDer(forge.util.createBuffer(bytes.toString('binary')));
  } catch {
    throw new Error('El archivo no es un certificado .p12 válido.');
  }
}
