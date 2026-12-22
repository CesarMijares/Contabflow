import Image from 'next/image';
import Link from 'next/link';
import { LoginShowcase } from '@/components/auth/login-showcase';

/**
 * Marco de registro, recuperar clave, confirmar correo y verificación en dos pasos: el mismo del login
 * (que tiene el suyo en (acceso)/login porque anima la apertura de la aplicación).
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col overflow-hidden bg-white font-body text-[#0A1B33] [color-scheme:light] lg:flex-row">
      <div className="flex flex-1 flex-col px-5 py-8 sm:px-10 lg:w-[46%] lg:flex-none lg:px-14 xl:px-[72px]">
        <Link
          href="/"
          aria-label="ContabFlow, ir al inicio"
          className="w-fit rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0B57B8]"
        >
          <Image src="/imagenes/contabflow-logo-grande.webp" alt="ContabFlow" width={900} height={143} priority className="h-auto w-[320px] max-w-full lg:w-[400px]" />
        </Link>
        <main className="my-auto w-full max-w-[420px] py-8">{children}</main>
        <footer className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-[#526077]">
          <Link href="/contacto" className="font-semibold text-[#0B57B8] hover:underline">
            ¿Necesitas ayuda?
          </Link>
          <Link href="/terminos" className="hover:underline">
            Términos
          </Link>
          <Link href="/privacidad" className="hover:underline">
            Privacidad
          </Link>
        </footer>
      </div>
      <LoginShowcase modo="empresa" entrando={false} />
    </div>
  );
}
