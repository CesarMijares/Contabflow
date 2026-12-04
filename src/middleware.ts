import { NextResponse, type NextRequest } from 'next/server';
import { buildContentSecurityPolicy, cspEnvFromProcess } from '@/lib/csp';

/**
 * CSP con nonce por petición. Next.js lee el nonce de la cabecera Content-Security-Policy de
 * la petición y lo pone en sus propios <script>; el layout lo pasa a Google Analytics.
 */
export function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const payment = request.nextUrl.pathname.startsWith('/pricing');
  const csp = buildContentSecurityPolicy({ nonce, payment, env: cspEnvFromProcess() });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Solo páginas: no API, archivos estáticos ni imágenes.
      source: '/((?!api|_next/static|_next/image|imagenes|templates|plantillas|favicon.ico|robots.txt|sitemap.xml).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
