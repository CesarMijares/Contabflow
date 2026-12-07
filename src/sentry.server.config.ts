import * as Sentry from '@sentry/nextjs';
import { SENTRY_TUNNEL_PATH, sentryBaseOptions } from '@/lib/sentry-options';

Sentry.init({
  ...sentryBaseOptions(process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN),
  // Reenvía a Sentry los eventos que el navegador manda a /api/monitoring.
  integrations: [Sentry.serveTunnelIntegration({ path: SENTRY_TUNNEL_PATH })],
});
