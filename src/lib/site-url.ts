const DEFAULT_SITE_URL = 'https://contabflow.vercel.app';

/**
 * URL pública de la app (sin barra final). Se usa en el mapa del sitio, robots y metadatos.
 * Acepta la variable con o sin "https://" (p. ej. "contabflow.vercel.app") y, si el valor
 * no es una URL válida, usa la de Vercel: un valor mal escrito nunca debe romper la compilación.
 */
export function siteUrl(env: NodeJS.ProcessEnv = process.env) {
  for (const candidate of [env.NEXT_PUBLIC_APP_URL, env.APP_URL]) {
    const raw = String(candidate ?? '').trim().replace(/^['"]|['"]$/g, '');
    if (!raw) continue;
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const url = new URL(withScheme);
      return `${url.protocol}//${url.host}${url.pathname}`.replace(/\/+$/, '');
    } catch {
      // Valor inválido: se prueba el siguiente.
    }
  }
  return DEFAULT_SITE_URL;
}

/** Solo producción se deja indexar: staging y vistas previas nunca deben aparecer en Google. */
export function isIndexable(env: NodeJS.ProcessEnv = process.env) {
  return env.VERCEL_ENV === 'production';
}

/** Páginas públicas que se ofrecen a los buscadores. */
export const PUBLIC_PAGES = [
  { path: '/', priority: 1, changeFrequency: 'weekly' },
  { path: '/signup', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/login', priority: 0.5, changeFrequency: 'yearly' },
  { path: '/contacto', priority: 0.6, changeFrequency: 'yearly' },
  { path: '/terminos', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/privacidad', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/politicas-reembolso', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/politicas-envio-entrega', priority: 0.2, changeFrequency: 'yearly' },
] as const;

/** Prefijos que los buscadores no deben recorrer (pantallas internas y APIs). */
export const PRIVATE_PREFIXES = ['/api/', '/admin', '/dashboard', '/company-wizard', '/payment-success', '/auth', '/dos-pasos', '/verificar-correo', '/forgot-password'];
