/**
 * Configuración común de Sentry (navegador, servidor y edge).
 *
 * ContabFlow maneja datos tributarios de terceros: Sentry recibe solo lo necesario para
 * depurar. Se apaga todo lo que el SDK recoge por defecto (cookies, cabeceras, cuerpos de
 * petición, parámetros de URL, datos de usuario, valores de variables) y, por si un mensaje
 * de error trae datos, se borran RUC, cédulas, claves de acceso, correos y tokens antes de enviar.
 */

/** Ruta propia por la que el navegador manda los eventos (la CSP solo permite 'self'). */
export const SENTRY_TUNNEL_PATH = '/api/monitoring';

/**
 * Organización y proyecto en Sentry (no son secretos). La integración de Vercel crea
 * SENTRY_ORG y SENTRY_PROJECT; si existen, mandan sobre estos valores.
 */
export const SENTRY_ORG = process.env.SENTRY_ORG || 'iatalenthub';
export const SENTRY_PROJECT = process.env.SENTRY_PROJECT || 'contabflow';

const PATRONES: [RegExp, string][] = [
  // Tokens JWT (Firebase ID tokens) y llaves tipo Bearer.
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[token]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [token]'],
  [/\b(sk|pk|rk|whsec|re|sntrys)_[A-Za-z0-9_]{8,}\b/g, '[llave]'],
  // Correos.
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[correo]'],
  // Claves de acceso del SRI (49 dígitos), RUC (13) y cédulas (10). Primero las más largas.
  [/\b\d{49}\b/g, '[clave-acceso]'],
  [/\b\d{13}\b/g, '[ruc]'],
  [/\b\d{10}\b/g, '[cedula]'],
  // Teléfonos de Ecuador (+593 9…, 09…).
  [/(\+593|\b0)9\d{8}\b/g, '[telefono]'],
];

/** Borra datos personales y secretos de un texto. */
export function scrubText(texto: string): string {
  let out = texto;
  for (const [patron, reemplazo] of PATRONES) out = out.replace(patron, reemplazo);
  return out;
}

const CLAVES_SENSIBLES = /pass|secret|token|clave|key|p12|certific|authorization|cookie|ruc|cedula|identificacion|email|correo|telefono/i;

/** Recorre un valor (objeto, arreglo o texto) y borra lo sensible. Corta en profundidad 6. */
export function scrubValue(valor: unknown, profundidad = 0): unknown {
  if (typeof valor === 'string') return scrubText(valor);
  if (valor === null || typeof valor !== 'object' || profundidad > 6) return valor;
  if (Array.isArray(valor)) return valor.map((v) => scrubValue(v, profundidad + 1));
  const out: Record<string, unknown> = {};
  for (const [clave, v] of Object.entries(valor as Record<string, unknown>)) {
    out[clave] = CLAVES_SENSIBLES.test(clave) ? '[filtrado]' : scrubValue(v, profundidad + 1);
  }
  return out;
}

type EventoSentry = {
  message?: string;
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: { message?: string; data?: Record<string, unknown> }[];
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  request?: { url?: string; query_string?: unknown; data?: unknown; cookies?: unknown; headers?: unknown };
  user?: unknown;
};

/** Limpia un evento antes de enviarlo (beforeSend). */
export function scrubEvent<T extends EventoSentry>(event: T): T {
  if (event.message) event.message = scrubText(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = scrubText(ex.value);
  }
  for (const b of event.breadcrumbs ?? []) {
    if (b.message) b.message = scrubText(b.message);
    if (b.data) b.data = scrubValue(b.data) as Record<string, unknown>;
  }
  if (event.extra) event.extra = scrubValue(event.extra) as Record<string, unknown>;
  if (event.contexts) event.contexts = scrubValue(event.contexts) as Record<string, unknown>;
  if (event.tags) event.tags = scrubValue(event.tags) as Record<string, unknown>;
  if (event.request) {
    if (event.request.url) event.request.url = scrubText(event.request.url.split('?')[0]);
    delete event.request.query_string;
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.headers;
  }
  delete event.user;
  return event;
}

/** Entorno de Sentry a partir de Vercel: production, staging (preview) o development. */
export function sentryEnvironment(vercelEnv = process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV) {
  if (vercelEnv === 'production') return 'production';
  if (vercelEnv === 'preview') return 'staging';
  return 'development';
}

/** Errores de ruido que no dicen nada del código (extensiones, red del usuario, navegación cancelada). */
export const IGNORAR_ERRORES: (string | RegExp)[] = [
  'ResizeObserver loop limit exceeded',
  'ResizeObserver loop completed with undelivered notifications',
  /^Failed to fetch$/,
  /^Load failed$/,
  /^NetworkError when attempting to fetch resource\.?$/,
  /^AbortError/,
  'NEXT_REDIRECT',
  'NEXT_NOT_FOUND',
  /chrome-extension:\/\//,
  /moz-extension:\/\//,
];

/** Opciones comunes de Sentry.init. Sin DSN o en desarrollo, Sentry queda apagado. */
export function sentryBaseOptions(dsn: string | undefined) {
  const environment = sentryEnvironment();
  return {
    dsn,
    environment,
    enabled: Boolean(dsn) && environment !== 'development',
    sendDefaultPii: false as const,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    // Trazas: una muestra pequeña en producción para no gastar el cupo del plan gratuito.
    tracesSampleRate: environment === 'production' ? 0.05 : 0.2,
    ignoreErrors: IGNORAR_ERRORES,
    beforeSend: scrubEvent,
    beforeBreadcrumb: <B extends { message?: string; data?: Record<string, unknown> }>(b: B) => {
      if (b.message) b.message = scrubText(b.message);
      if (b.data) b.data = scrubValue(b.data) as Record<string, unknown>;
      return b;
    },
  };
}
