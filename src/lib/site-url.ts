/** URL pública de la app (sin barra final). Se usa en el mapa del sitio, robots y metadatos. */
export function siteUrl(env: NodeJS.ProcessEnv = process.env) {
  return String(env.NEXT_PUBLIC_APP_URL || env.APP_URL || 'https://contabflow.vercel.app').replace(/\/+$/, '');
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
