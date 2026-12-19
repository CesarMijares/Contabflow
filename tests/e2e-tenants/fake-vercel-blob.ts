/** Vercel Blob en memoria: guarda archivos por pathname para probar /api/blob/*. */
export const blobs = new Map<string, { body: string; contentType: string }>();
export async function put(pathname: string, file: any, opts?: any) {
  const body = typeof file === 'string' ? file : Buffer.isBuffer(file) ? file.toString('latin1') : await file.text?.() ?? String(file);
  blobs.set(pathname, { body, contentType: opts?.contentType || file?.type || 'application/octet-stream' });
  return { pathname, url: `https://blob.test/${pathname}`, downloadUrl: `https://blob.test/${pathname}` };
}
export async function get(pathname: string, _opts?: any) {
  const b = blobs.get(pathname);
  if (!b) return null;
  return {
    statusCode: 200,
    stream: new Blob([b.body]).stream(),
    blob: { contentType: b.contentType, size: b.body.length, etag: '"e"', pathname, uploadedAt: new Date() },
    headers: new Headers({ 'content-type': b.contentType }),
  };
}
export async function del(pathname: string | string[]) {
  // Igual que @vercel/blob: acepta una ruta o una lista.
  for (const p of Array.isArray(pathname) ? pathname : [pathname]) blobs.delete(p);
}
export async function head(pathname: string) {
  return blobs.has(pathname) ? { pathname } : null;
}
export async function list() {
  return { blobs: [...blobs.keys()].map((pathname) => ({ pathname })) };
}
