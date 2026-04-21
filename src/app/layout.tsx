import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/contexts/auth-context';
import { Toaster } from '@/components/ui/toaster';
import { FirebaseClientProvider } from '@/firebase';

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
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;700&family=Source+Code+Pro:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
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
