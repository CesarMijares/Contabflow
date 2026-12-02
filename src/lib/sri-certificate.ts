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

/** Devuelve el pathname del blob solo si pertenece a la carpeta de certificados de esa empresa. */
export function resolveCertificatePathname(companyId: string, firma: StoredFirma): string | null {
  let pathname = String(firma.certificado_pathname || '').trim();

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
      `El certificado de firma electrónica venció el ${cert.validity.notAfter.toISOString().slice(0, 10)}. Renuévalo antes de emitir.`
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
