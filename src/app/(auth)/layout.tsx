import Image from 'next/image';
import Link from 'next/link';

/**
 * Marco de las pantallas de acceso (login, registro, recuperar clave, verificar correo,
 * verificación en dos pasos): fondo azul marino sólido, logo arriba y enlaces legales abajo.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#071A3A] font-body text-[#E8EEF8]">
      <header className="flex flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-10">
        <Link
          href="/"
          aria-label="ContabFlow, ir al inicio"
          className="flex rounded-[10px] bg-white px-3.5 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <Image
            src="/imagenes/contabflow-logo-horizontal.png"
            alt="ContabFlow"
            width={164}
            height={26}
            priority
            className="h-[26px] w-auto"
          />
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-10 pt-2 sm:px-6">{children}</main>

      <footer className="flex flex-wrap justify-center gap-5 px-6 pb-6 text-xs">
        <Link href="/terminos" className="text-[#C5D2E8] hover:text-white">
          Términos
        </Link>
        <Link href="/privacidad" className="text-[#C5D2E8] hover:text-white">
          Privacidad
        </Link>
        <Link href="/contacto" className="text-[#C5D2E8] hover:text-white">
          Soporte
        </Link>
      </footer>
    </div>
  );
}
