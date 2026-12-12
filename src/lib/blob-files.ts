/**
 * Reglas de archivos en Vercel Blob (privado): qué se puede subir, dónde se guarda,
 * quién lo puede leer y con qué cabeceras se entrega.
 *
 * El tipo real se detecta por los primeros bytes: el Content-Type y la extensión los
 * manda el navegador y no son confiables.
 */

export type UploadScope = 'billing-proof' | 'product-image' | 'purchase-invoice' | 'sales-invoice' | 'scanned-document' | 'support-attachment';

export type DetectedType = { mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf'; ext: 'png' | 'jpg' | 'webp' | 'pdf' };

const MB = 1024 * 1024;
const IMAGES: DetectedType['mime'][] = ['image/png', 'image/jpeg', 'image/webp'];
const DOCUMENTS: DetectedType['mime'][] = [...IMAGES, 'application/pdf'];

export const SCOPE_RULES: Record<UploadScope, { folder: string; root: 'company-assets' | 'billing-proofs'; types: DetectedType['mime'][]; maxBytes: number; error: string }> = {
  'billing-proof': { folder: '', root: 'billing-proofs', types: DOCUMENTS, maxBytes: 10 * MB, error: 'El comprobante debe ser imagen (JPG, PNG o WebP) o PDF.' },
  'product-image': { folder: 'productos', root: 'company-assets', types: IMAGES, maxBytes: 2 * MB, error: 'La imagen del producto debe ser JPG, PNG o WebP.' },
  'purchase-invoice': { folder: 'facturas-compras', root: 'company-assets', types: DOCUMENTS, maxBytes: 10 * MB, error: 'El documento debe ser JPG, PNG, WebP o PDF.' },
  'sales-invoice': { folder: 'facturas-ventas', root: 'company-assets', types: DOCUMENTS, maxBytes: 10 * MB, error: 'El documento debe ser JPG, PNG, WebP o PDF.' },
  'scanned-document': { folder: 'documentos-escaneados', root: 'company-assets', types: DOCUMENTS, maxBytes: 10 * MB, error: 'El documento debe ser JPG, PNG, WebP o PDF.' },
  // Capturas o PDF adjuntos a un ticket de soporte (ítem 55).
  'support-attachment': { folder: 'soporte', root: 'company-assets', types: DOCUMENTS, maxBytes: 5 * MB, error: 'El adjunto debe ser una imagen (JPG, PNG o WebP) o un PDF de hasta 5 MB.' },
};

export const UPLOAD_SCOPES = Object.keys(SCOPE_RULES) as UploadScope[];

export function isUploadScope(value: string): value is UploadScope {
  return (UPLOAD_SCOPES as string[]).includes(value);
}

/** Tipo real por la firma de bytes. null si no es PNG, JPG, WebP ni PDF. */
export function detectFileType(bytes: Uint8Array): DetectedType | null {
  const at = (i: number, ...values: number[]) => values.every((v, k) => bytes[i + k] === v);
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: 'image/png', ext: 'png' };
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return { mime: 'image/jpeg', ext: 'jpg' };
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { mime: 'image/webp', ext: 'webp' };
  // %PDF- en los primeros 1024 bytes (algunos generadores ponen basura antes).
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (head.includes('%PDF-')) return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

/** Valida un archivo para un scope. Devuelve el tipo detectado o un mensaje de error. */
export function validateUpload(scope: UploadScope, bytes: Uint8Array): { type: DetectedType } | { error: string } {
  const rule = SCOPE_RULES[scope];
  if (!bytes.length) return { error: 'El archivo está vacío.' };
  if (bytes.length > rule.maxBytes) return { error: `El archivo no debe superar ${rule.maxBytes / MB} MB.` };
  const type = detectFileType(bytes);
  if (!type || !rule.types.includes(type.mime)) return { error: rule.error };
  return { type };
}

/** Nombre seguro: solo letras, números, punto, guion y guion bajo; máximo 60 caracteres; extensión real. */
export function safeFileName(name: string, ext: DetectedType['ext']) {
  const base = String(name || 'archivo')
    .replace(/\.[a-zA-Z0-9]{1,8}$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'archivo'}.${ext}`;
}

export function buildPathname(scope: UploadScope, companyId: string, fileName: string, ext: DetectedType['ext'], unique: string) {
  const rule = SCOPE_RULES[scope];
  const folder = rule.folder ? `${rule.folder}/` : '';
  return `${rule.root}/${companyId}/${folder}${unique}-${safeFileName(fileName, ext)}`;
}

const hasTraversal = (pathname: string) => /[\\]|(^|\/)\.\.?(\/|$)/.test(pathname) || pathname.startsWith('/');

/** Prefijos bajo los que una empresa guarda archivos. */
export function pathnameBelongsToCompany(pathname: string, companyId: string, roots = ['company-assets', 'billing-proofs', 'uploads']) {
  if (!companyId || !pathname || hasTraversal(pathname)) return false;
  return roots.some((root) => pathname.startsWith(`${root}/${companyId}/`));
}

/** El .p12 de firma electrónica solo lo lee el servidor al firmar: nunca se descarga ni se borra por la API genérica. */
export function isCertificatePath(pathname: string) {
  return /^company-assets\/[^/]+\/certificado\//.test(pathname);
}

/** Cabeceras para entregar un archivo guardado. Solo imágenes y PDF se muestran en el navegador. */
export function safeFileHeaders(storedContentType: string | undefined, pathname: string) {
  const type = String(storedContentType || '').split(';')[0].trim().toLowerCase();
  const inline = (DOCUMENTS as string[]).includes(type);
  const name = (pathname.split('/').pop() || 'archivo').replace(/[^a-zA-Z0-9._-]/g, '-');
  return {
    'Content-Type': inline ? type : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    'Cache-Control': 'private, no-store',
  };
}
