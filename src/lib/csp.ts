/**
 * Content-Security-Policy de ContabFlow. La arma el middleware en cada petición de página.
 *
 * - Páginas normales: scripts solo con el nonce de esa respuesta + 'strict-dynamic' (lo que
 *   carga un script confiable también lo es: Firebase Auth, Google Analytics). Sin
 *   'unsafe-inline' efectivo: un <script> inyectado por XSS no se ejecuta.
 * - Páginas de pago (/pricing): política anterior con 'unsafe-inline' y 'unsafe-eval', porque el
 *   widget de Datafast/OPPWA usa eval y manejadores en línea.
 * - Estilos: 'unsafe-inline' (React, Radix y Tailwind ponen estilos en línea).
 */
export type CspEnv = { isLocalDev: boolean; isPreview: boolean; firebaseAuthDomain?: string; authEmulator?: string };

const OPPWA = ['https://test.oppwa.com', 'https://eu-test.oppwa.com', 'https://eu-prod.oppwa.com', 'https://oppwa.com'];

export function cspEnvFromProcess(): CspEnv {
  const domain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  return {
    isLocalDev: !process.env.VERCEL_ENV && process.env.NODE_ENV !== 'production',
    isPreview: process.env.VERCEL_ENV === 'preview',
    firebaseAuthDomain: domain ? `https://${domain}` : undefined,
    // Pruebas de navegador con el emulador de Auth; nunca en Vercel.
    authEmulator: !process.env.VERCEL && process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ? `http://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST}` : undefined,
  };
}

export function buildContentSecurityPolicy(opts: { nonce?: string; payment?: boolean; env: CspEnv }) {
  const { nonce, payment, env } = opts;
  const vercelLive = env.isPreview ? ['https://vercel.live', 'https://*.pusher.com', 'wss://*.pusher.com'] : [];

  const scriptSrc =
    nonce && !payment
      ? [
          `'nonce-${nonce}'`,
          "'strict-dynamic'",
          // Respaldo para navegadores viejos sin 'strict-dynamic' (los modernos ignoran estas dos)
          "'self'",
          'https:',
          ...(env.isLocalDev ? ["'unsafe-eval'"] : []),
        ]
      : [
          "'self'",
          "'unsafe-inline'",
          ...(payment || env.isLocalDev ? ["'unsafe-eval'"] : []),
          'https://apis.google.com',
          'https://www.googletagmanager.com',
          'https://www.google-analytics.com',
          'https://www.datafast.com.ec',
          ...OPPWA,
          ...(env.isPreview ? ['https://vercel.live'] : []),
        ];

  const connectSrc = [
    "'self'",
    'https://*.googleapis.com',
    'https://apis.google.com',
    'https://*.firebaseio.com',
    'wss://*.firebaseio.com',
    'https://www.google-analytics.com',
    'https://region1.google-analytics.com',
    'https://*.google-analytics.com',
    'https://api.stripe.com',
    'https://checkout.stripe.com',
    'https://www.datafast.com.ec',
    ...OPPWA,
    'https://blob.vercel-storage.com',
    'https://*.blob.vercel-storage.com',
    ...vercelLive,
    // Agente de escaneo local (corre en la PC del usuario)
    'http://127.0.0.1:4567',
    ...(env.authEmulator ? [env.authEmulator] : []),
    ...(env.isLocalDev ? ['ws://localhost:*', 'http://localhost:*'] : []),
  ];

  const frameSrc = [
    "'self'",
    ...(env.firebaseAuthDomain ? [env.firebaseAuthDomain] : []),
    'https://*.firebaseapp.com',
    'https://accounts.google.com',
    // Mapa de ubicación de sesiones (página Seguridad)
    'https://www.openstreetmap.org',
    'https://js.stripe.com',
    'https://hooks.stripe.com',
    'https://checkout.stripe.com',
    ...OPPWA,
    ...(env.isPreview ? ['https://vercel.live'] : []),
  ];

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://vercel.live https://assets.vercel.com",
    "style-src 'self' 'unsafe-inline' https://www.datafast.com.ec https://*.oppwa.com https://oppwa.com",
    `script-src ${scriptSrc.join(' ')}`,
    `connect-src ${connectSrc.join(' ')}`,
    `frame-src ${frameSrc.join(' ')}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    `form-action 'self' ${OPPWA.join(' ')}`,
    ...(env.isLocalDev || env.authEmulator ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}
