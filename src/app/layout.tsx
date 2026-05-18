import type { Metadata } from 'next';
import Script from 'next/script';
import { Inter, Space_Grotesk, Source_Code_Pro } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/contexts/auth-context';
import { Toaster } from '@/components/ui/toaster';
import { FirebaseClientProvider } from '@/firebase';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-body',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-headline',
});

const sourceCodePro = Source_Code_Pro({
  subsets: ['latin'],
  variable: '--font-mono',
});

const GA_MEASUREMENT_ID = 'G-SKKGPMKXLK';

export const metadata: Metadata = {
  title: 'Contabflow',
  description: 'Software de contabilidad moderno',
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_MEASUREMENT_ID}');
        `}
      </Script>
      <body className={`${inter.variable} ${spaceGrotesk.variable} ${sourceCodePro.variable} font-body antialiased`}>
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
