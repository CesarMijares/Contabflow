/**
 * Ruta de regreso después de iniciar sesión (`/login?next=/facturacion`).
 * Solo rutas internas: nada que empiece con `//` o `/\` (otro dominio), sin esquema, sin
 * caracteres de control y sin volver a las pantallas de acceso. Evita redirecciones abiertas.
 */
const AUTH_PATHS = ['/login', '/signup', '/forgot-password', '/verificar-correo'];

export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || value.length > 512) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (/[\u0000-\u001f\u007f]/.test(value) || /^\/[a-z]+:/i.test(value)) return null;
  const pathname = value.split(/[?#]/)[0].toLowerCase();
  if (AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  return value;
}

/** `/login?next=<ruta actual>` para volver después de entrar. */
export function loginUrlWithNext(currentPath: string) {
  const next = safeNextPath(currentPath);
  return next && next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login';
}
