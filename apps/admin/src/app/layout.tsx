import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ContabFlow · App interna',
  description: 'Acceso interno del equipo ContabFlow',
  robots: { index: false, follow: false, noarchive: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
