/**
 * Páginas donde carga Google Analytics (ítem 58): solo las públicas. Dentro de la app no se
 * envía nada a Google; el uso de la app se mide con la analítica propia (panel Uso de la app interna).
 */
export const PUBLIC_ANALYTICS_PATHS = [
  '/',
  '/contacto',
  '/privacidad',
  '/terminos',
  '/politicas-envio-entrega',
  '/politicas-reembolso',
  '/login',
  '/signup',
] as const;

/** true si la ruta (con o sin consulta o ancla) es una página pública. */
export function isPublicAnalyticsPath(pathOrUrl: string | null | undefined): boolean {
  if (!pathOrUrl) return false;
  let path = String(pathOrUrl);
  try {
    path = new URL(path, 'https://x.invalid').pathname;
  } catch {
    return false;
  }
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return (PUBLIC_ANALYTICS_PATHS as readonly string[]).includes(path);
}
