import type { Metadata } from 'next';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://contabflow.com';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'ContabFlow | Contabilidad automatica para empresas',
    template: '%s | ContabFlow',
  },
  description:
    'ContabFlow automatiza contabilidad, compras, ventas, inventario, cuentas por pagar, cuentas por cobrar y declaraciones tributarias para empresas en Ecuador.',
  keywords: [
    'contabilidad automatica',
    'software contable Ecuador',
    'SaaS contable',
    'facturacion electronica',
    'formulario 104',
    'inventario contable',
  ],
  openGraph: {
    title: 'ContabFlow',
    description: 'Contabilidad automatica para operar con compras, ventas, impuestos y reportes en un solo sistema.',
    url: siteUrl,
    siteName: 'ContabFlow',
    locale: 'es_EC',
    type: 'website',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-EC">
      <body>{children}</body>
    </html>
  );
}
