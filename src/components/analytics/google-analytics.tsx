'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { isPublicAnalyticsPath } from '@/lib/analytics-paths';

/**
 * Google Analytics solo en las páginas públicas (ítem 58).
 * - Si la primera página es de la app, el script ni se carga.
 * - Si se cargó en una página pública y luego se navega dentro de la app, se apaga con
 *   window['ga-disable-<id>'] ANTES de que cambie la dirección: se envuelve history.pushState
 *   y replaceState, y se escucha popstate antes que Google, para que no registre páginas internas.
 */
declare global {
  interface Window {
    __cfGaGuard?: boolean;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

function installGuard(id: string) {
  if (typeof window === 'undefined' || window.__cfGaGuard) return;
  window.__cfGaGuard = true;
  const flag = `ga-disable-${id}` as const;
  const update = (url: unknown) => {
    window[flag] = !isPublicAnalyticsPath(typeof url === 'string' ? url : url instanceof URL ? url.href : window.location.pathname);
  };
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (data: any, unused: string, url?: string | URL | null) => {
      if (url !== undefined && url !== null) update(url);
      return original(data, unused, url);
    };
  }
  window.addEventListener('popstate', () => update(window.location.pathname));
  update(window.location.pathname);
}

export function GoogleAnalytics({ id, nonce }: { id: string; nonce?: string }) {
  const pathname = usePathname();
  const [load, setLoad] = useState(false);

  useEffect(() => {
    installGuard(id);
    const publica = isPublicAnalyticsPath(pathname);
    window[`ga-disable-${id}`] = !publica;
    if (publica) setLoad(true);
  }, [id, pathname]);

  if (!load || !id) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${id}`} strategy="afterInteractive" nonce={nonce} />
      <Script id="google-analytics" strategy="afterInteractive" nonce={nonce}>
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${id}');
        `}
      </Script>
    </>
  );
}
