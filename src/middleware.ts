import { NextResponse, type NextRequest } from 'next/server';
import { buildContentSecurityPolicy, cspEnvFromProcess } from '@/lib/csp';
import { cabecerasRutaCors, esRutaCorsPwa, rutaCorsOriginPermitido } from '@/lib/ruta-cors';

/**
 * CSP con nonce por petición. Next.js lee el nonce de la cabecera Content-Security-Policy de
 * la petición y lo pone en sus propios <script>; el layout lo pasa a Google Analytics.
 *
 * Además, CORS acotado para la PWA Ruta Mayorista (otro origen): solo las rutas
 * de la API de ruta y de entrada, y solo orígenes conocidos (ver ruta-cors.ts).
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (esRutaCorsPwa(pathname)) {
    const origin = rutaCorsOriginPermitido(request.headers.get('origin'));
    if (request.method === 'OPTIONS') {
      return new NextResponse(null, {
        status: origin ? 204 : 403,
        headers: origin ? cabecerasRutaCors(origin) : {},
      });
    }
    const response = NextResponse.next();
    if (origin) {
      for (const [key, value] of Object.entries(cabecerasRutaCors(origin))) {
        response.headers.set(key, value);
      }
    }
    return response;
  }

  const nonce = btoa(crypto.randomUUID());
  const payment = pathname.startsWith('/pricing');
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
    // API que la PWA de ruta llama cross-origin (CORS acotado).
    '/api/ruta/:path*',
    '/api/auth/profile',
    '/api/security/sessions',
    '/api/security/mfa',
    '/api/company/list',
  ],
};
