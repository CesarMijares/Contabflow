import Link from 'next/link';
import { ReactNode } from 'react';

const legalLinks = [
  { href: '/privacidad', label: 'Privacidad' },
  { href: '/terminos', label: 'Terminos' },
  { href: '/acuerdo-encargo', label: 'Encargo de datos' },
  { href: '/contacto', label: 'Contacto' },
  { href: '/politicas-envio-entrega', label: 'Envio y entrega' },
  { href: '/politicas-reembolso', label: 'Reembolsos' },
];

export function PublicLegalLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-5 py-5 md:flex-row md:items-center md:justify-between">
          <Link href="/login" className="text-2xl font-bold text-blue-700">
            ContabFlow
          </Link>
          <nav className="flex flex-wrap gap-2 text-sm">
            {legalLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-md border bg-white px-3 py-2 text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <section className="border-b bg-gradient-to-r from-blue-700 to-blue-950 text-white">
        <div className="mx-auto max-w-5xl px-5 py-10">
          <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-blue-100">
            Informacion comercial y legal
          </p>
          <h1 className="text-3xl font-bold md:text-4xl">{title}</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-blue-50 md:text-base">
            {description}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-8">
        <article className="rounded-lg border bg-white p-6 shadow-sm md:p-8">
          <div className="prose prose-slate max-w-none prose-headings:text-blue-950 prose-a:text-blue-700">
            {children}
          </div>
        </article>
      </section>
    </main>
  );
}
