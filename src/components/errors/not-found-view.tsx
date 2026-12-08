'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  BookOpen,
  CreditCard,
  FileText,
  Landmark,
  LifeBuoy,
  LogIn,
  Mail,
  ReceiptText,
  ShieldCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';

type QuickLink = { href: string; title: string; description: string; icon: LucideIcon };

/** Con sesión: lo que más usan los clientes. */
const APP_LINKS: QuickLink[] = [
  { href: '/facturacion', title: 'Facturación', description: 'Emitir y consultar comprobantes', icon: ReceiptText },
  { href: '/clientes', title: 'Clientes', description: 'Fichas y estados de cuenta', icon: Users },
  { href: '/libro-diario', title: 'Libro diario', description: 'Asientos y movimientos', icon: BookOpen },
  { href: '/tributos-sri', title: 'Tributos SRI', description: 'Formularios 104, 102 y ATS', icon: Landmark },
  { href: '/mi-suscripcion', title: 'Mi suscripción', description: 'Plan, renovación y datos', icon: CreditCard },
  { href: '/soporte', title: 'Soporte', description: 'Escríbenos si algo falla', icon: LifeBuoy },
];

/** Sin sesión: páginas públicas (las internas solo llevarían al inicio de sesión). */
const PUBLIC_LINKS: QuickLink[] = [
  { href: '/login', title: 'Iniciar sesión', description: 'Entra a tu cuenta', icon: LogIn },
  { href: '/signup', title: 'Crear cuenta', description: '14 días de prueba gratis', icon: UserPlus },
  { href: '/contacto', title: 'Contacto', description: 'Habla con nosotros', icon: Mail },
  { href: '/terminos', title: 'Términos', description: 'Condiciones del servicio', icon: FileText },
  { href: '/privacidad', title: 'Privacidad', description: 'Cómo protegemos tus datos', icon: ShieldCheck },
  { href: '/politicas-reembolso', title: 'Reembolsos', description: 'Política de devoluciones', icon: CreditCard },
];

export function NotFoundView() {
  const { user, isLoading } = useAuth();
  const conSesion = Boolean(user);
  const links = conSesion ? APP_LINKS : PUBLIC_LINKS;
  const destino = conSesion ? { href: '/dashboard', label: 'Ir al resumen' } : { href: '/', label: 'Ir al inicio' };

  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <section className="flex flex-col bg-gradient-to-br from-blue-900 via-blue-600 to-violet-600 px-6 py-8 text-white md:px-14 md:py-10">
        <Link href="/" className="flex items-center gap-2.5 text-xl font-bold">
          <span className="h-9 w-9 rounded-lg bg-white/25" aria-hidden />
          ContabFlow
        </Link>
        <div className="my-10 md:my-auto">
          <p className="text-7xl font-extrabold leading-none md:text-9xl" aria-hidden>
            404
          </p>
          <h1 className="mt-3 text-3xl font-bold md:text-4xl">Página no encontrada</h1>
          <p className="mt-3 max-w-md text-base text-white/85 md:text-lg">
            El enlace no existe o cambió de lugar. Elige a dónde quieres ir.
          </p>
          <Link
            href={destino.href}
            className="mt-7 inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 font-semibold text-blue-900 shadow-sm transition hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-blue-700"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {destino.label}
          </Link>
        </div>
      </section>

      <section className="bg-slate-50 px-6 py-10 md:px-14 md:py-20">
        <h2 className="text-xl font-semibold text-slate-900">Accesos rápidos</h2>
        <p className="mt-1 text-sm text-slate-500">
          {conSesion ? 'Lo que más usan nuestros clientes' : 'Páginas de ContabFlow'}
        </p>
        <ul className={`mt-7 grid gap-3.5 sm:grid-cols-2 ${isLoading ? 'opacity-60' : ''}`}>
          {links.map(({ href, title, description, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex h-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-300 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <span className="grid h-9 w-9 flex-none place-items-center rounded-lg bg-blue-50 text-blue-600">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-semibold text-slate-900">{title}</span>
                  <span className="text-sm text-slate-500">{description}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-slate-600">
          ¿Llegaste aquí desde un enlace de ContabFlow?{' '}
          <Link href={conSesion ? '/soporte' : '/contacto'} className="font-semibold text-blue-600 hover:underline">
            Avísanos
          </Link>{' '}
          y lo corregimos.
        </p>
      </section>
    </div>
  );
}
