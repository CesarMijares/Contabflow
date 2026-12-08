import type { Metadata } from 'next';
import Script from 'next/script';
import { headers } from 'next/headers';
import './globals.css';
import { AuthProvider } from '@/contexts/auth-context';
import { Toaster } from '@/components/ui/toaster';
import { FirebaseClientProvider } from '@/firebase';
import { isIndexable, siteUrl } from '@/lib/site-url';

const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || 'G-SKKGPMKXLK';

const DESCRIPTION =
  'Software de contabilidad y facturación electrónica para Ecuador: comprobantes autorizados por el SRI, libros contables, inventario y formularios 104, 102 y ATS.';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'ContabFlow | Contabilidad y facturación electrónica en Ecuador', template: '%s | ContabFlow' },
  description: DESCRIPTION,
  applicationName: 'ContabFlow',
  openGraph: {
    type: 'website',
    locale: 'es_EC',
    siteName: 'ContabFlow',
    title: 'ContabFlow | Contabilidad y facturación electrónica en Ecuador',
    description: DESCRIPTION,
    url: '/',
  },
  twitter: { card: 'summary', title: 'ContabFlow', description: DESCRIPTION },
  robots: isIndexable() ? { index: true, follow: true } : { index: false, follow: false },
  icons: {
    icon: [
      { url: '/imagenes/favicon.ico' },
      { url: '/imagenes/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/imagenes/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    shortcut: '/imagenes/favicon.ico',
    apple: '/imagenes/apple-touch-icon.png',
  },
  manifest: '/imagenes/site.webmanifest',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Nonce de la CSP de esta respuesta (src/middleware.ts): sin él, el navegador bloquea los scripts.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="es" suppressHydrationWarning>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
        nonce={nonce}
      />
      <Script id="google-analytics" strategy="afterInteractive" nonce={nonce}>
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_MEASUREMENT_ID}');
        `}
      </Script>
      <body className="font-body antialiased">
        <FirebaseClientProvider>
          <AuthProvider>
            {children}
            <Toaster />
          </AuthProvider>
        </FirebaseClientProvider>
      </body>
    </html>
  );
}
