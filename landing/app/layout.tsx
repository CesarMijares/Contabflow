import type { Metadata } from 'next';
import Script from 'next/script';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://contabflow.com';
const gaMeasurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || 'G-SKKGPMKXLK';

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
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${gaMeasurementId}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${gaMeasurementId}');
        `}
      </Script>
      <body>{children}</body>
    </html>
  );
}
