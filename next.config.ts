import type {NextConfig} from 'next';

/**
 * Cabeceras de seguridad. La CSP se aplica (ya no es solo Report-Only).
 * - 'unsafe-eval' solo en desarrollo local y en la página de pago (el widget de Datafast/OPPWA lo usa).
 * - Vercel Live (barra de comentarios) solo en despliegues preview.
 * - Login con Google (signInWithPopup): apis.google.com + iframe del authDomain de Firebase,
 *   y COOP same-origin-allow-popups para que el popup pueda devolver el resultado.
 */
const isLocalDev = !process.env.VERCEL_ENV && process.env.NODE_ENV !== 'production';
const isPreview = process.env.VERCEL_ENV === 'preview';
const firebaseAuthDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
  ? `https://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN}`
  : '';

const OPPWA = ['https://test.oppwa.com', 'https://eu-test.oppwa.com', 'https://eu-prod.oppwa.com', 'https://oppwa.com'];
const VERCEL_LIVE = isPreview ? ['https://vercel.live', 'https://*.pusher.com', 'wss://*.pusher.com'] : [];

function buildCsp({ allowEval }: { allowEval: boolean }) {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(allowEval || isLocalDev ? ["'unsafe-eval'"] : []),
    'https://apis.google.com',
    'https://www.googletagmanager.com',
    'https://www.google-analytics.com',
    'https://www.datafast.com.ec',
    ...OPPWA,
    ...(isPreview ? ['https://vercel.live'] : []),
  ];
  const connectSrc = [
    "'self'",
    'https://*.googleapis.com',
    'https://apis.google.com',
    'https://*.firebaseio.com',
    'wss://*.firebaseio.com',
    'https://www.google-analytics.com',
    'https://region1.google-analytics.com',
    'https://api.stripe.com',
    'https://checkout.stripe.com',
    'https://www.datafast.com.ec',
    ...OPPWA,
    'https://blob.vercel-storage.com',
    'https://*.blob.vercel-storage.com',
    ...VERCEL_LIVE,
    // Agente de escaneo local (corre en la PC del usuario)
    'http://127.0.0.1:4567',
    ...(isLocalDev ? ['ws://localhost:*', 'http://localhost:*'] : []),
  ];
  const frameSrc = [
    "'self'",
    ...(firebaseAuthDomain ? [firebaseAuthDomain] : []),
    'https://*.firebaseapp.com',
    'https://accounts.google.com',
    // Mapa de ubicación de sesiones (página Seguridad)
    'https://www.openstreetmap.org',
    'https://js.stripe.com',
    'https://hooks.stripe.com',
    'https://checkout.stripe.com',
    ...OPPWA,
    ...(isPreview ? ['https://vercel.live'] : []),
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
    ...(isLocalDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

const baseHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self), interest-cohort=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  ...(isLocalDev
    ? []
    : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
];

const securityHeaders = [...baseHeaders, { key: 'Content-Security-Policy', value: buildCsp({ allowEval: false }) }];
const paymentHeaders = [...baseHeaders, { key: 'Content-Security-Policy', value: buildCsp({ allowEval: true }) }];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'api.qrserver.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        // Páginas de pago con el widget de Datafast (requiere eval). Va después para sobrescribir.
        source: '/pricing/:path*',
        headers: paymentHeaders,
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
    ];
  },
};

export default nextConfig;
