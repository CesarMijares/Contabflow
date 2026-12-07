import * as Sentry from '@sentry/nextjs';
import { SENTRY_TUNNEL_PATH, sentryBaseOptions } from '@/lib/sentry-options';

Sentry.init({
  ...sentryBaseOptions(process.env.NEXT_PUBLIC_SENTRY_DSN),
  // El navegador envía a nuestro dominio: la CSP solo permite 'self' y los bloqueadores no lo cortan.
  tunnel: { path: SENTRY_TUNNEL_PATH },
  // Sin grabación de sesiones: verían facturas y datos de clientes.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
