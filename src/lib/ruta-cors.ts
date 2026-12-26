/**
 * CORS acotado para la PWA Ruta Mayorista (Fase 2), que vive en otro origen
 * (ruta.iatalenthub.com propuesto) y llama a /api/ruta/* más los endpoints de
 * sesión/perfil/empresas que necesita para entrar. Nunca `*`: la API usa
 * Bearer + cabecera de sesión, y solo orígenes conocidos pueden leerla.
 * Orígenes extra por RUTA_CORS_ORIGINS (separados por coma) sin desplegar código.
 */
const DEFAULT_ORIGINS = [
  'https://ruta.iatalenthub.com',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
];

export function rutaCorsOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const extra = String(env.RUTA_CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return [...new Set([...DEFAULT_ORIGINS, ...extra])];
}

export function rutaCorsOriginPermitido(
  origin: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!origin) return null;
  const limpio = origin.trim().replace(/\/$/, '');
  return rutaCorsOrigins(env).includes(limpio) ? limpio : null;
}

/** Rutas que la PWA necesita cross-origin: API de ruta + entrada (perfil, sesión, MFA, empresas). */
export function esRutaCorsPwa(pathname: string): boolean {
  return (
    pathname.startsWith('/api/ruta/') ||
    pathname === '/api/auth/profile' ||
    pathname === '/api/security/sessions' ||
    pathname === '/api/security/mfa' ||
    pathname === '/api/company/list'
  );
}

export function cabecerasRutaCors(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-contabflow-session-id',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
