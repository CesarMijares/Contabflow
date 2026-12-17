import type {NextConfig} from 'next';
import {withSentryConfig} from '@sentry/nextjs/config';
import {SENTRY_ORG, SENTRY_PROJECT} from './src/lib/sentry-options';

/**
 * Cabeceras de seguridad. La Content-Security-Policy NO va aquí: la arma src/middleware.ts en
 * cada petición con un nonce nuevo (src/lib/csp.ts).
 */
const isLocalDev = !process.env.VERCEL_ENV && process.env.NODE_ENV !== 'production';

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

const securityHeaders = baseHeaders;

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
  /**
   * El panel interno ya no vive en la app de clientes: /admin y sus subrutas redirigen
   * de forma permanente a la app interna del equipo (admin.iatalenthub.com).
   * Soporte, billing, uso y cuentas canceladas tienen ruta equivalente; el resto cae en el panel general.
   */
  async redirects() {
    const internalApp = 'https://admin.iatalenthub.com';
    return [
      { source: '/admin', destination: `${internalApp}/`, permanent: true },
      { source: '/admin/soporte', destination: `${internalApp}/soporte`, permanent: true },
      { source: '/admin/soporte/:path*', destination: `${internalApp}/soporte`, permanent: true },
      { source: '/admin/billing', destination: `${internalApp}/billing`, permanent: true },
      { source: '/admin/billing/:path*', destination: `${internalApp}/billing`, permanent: true },
      { source: '/admin/uso', destination: `${internalApp}/uso`, permanent: true },
      { source: '/admin/uso/:path*', destination: `${internalApp}/uso`, permanent: true },
      { source: '/admin/cuentas-canceladas', destination: `${internalApp}/cuentas-canceladas`, permanent: true },
      { source: '/admin/cuentas-canceladas/:path*', destination: `${internalApp}/cuentas-canceladas`, permanent: true },
      { source: '/admin/:path*', destination: `${internalApp}/`, permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
    ];
  },
};

/**
 * Sentry: sube los mapas de código al compilar en Vercel (con SENTRY_AUTH_TOKEN) y los borra del
 * despliegue para no publicar el código fuente. Sin el token, compila igual y solo lo avisa.
 */
export default withSentryConfig(nextConfig, {
  org: SENTRY_ORG,
  project: SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  sourcemaps: { deleteSourcemapsAfterUpload: true },
});
