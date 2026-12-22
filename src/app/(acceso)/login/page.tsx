'use client';

import { Suspense, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { LoginForm, type LoginMode } from '@/components/auth/login-form';
import { LoginShowcase } from '@/components/auth/login-showcase';

/** Entrada a ContabFlow: formulario a la izquierda y la aplicación por dentro a la derecha. */
export default function LoginPage() {
  const [modo, setModo] = useState<LoginMode>('empresa');
  // Al entrar, el formulario se recoge y la vista de la aplicación ocupa toda la pantalla.
  const [entrando, setEntrando] = useState(false);

  return (
    <div className="flex min-h-screen flex-col overflow-hidden bg-white font-body text-[#0A1B33] [color-scheme:light] lg:flex-row">
      <div
        className={`flex flex-col overflow-hidden transition-all duration-500 ease-in-out motion-reduce:transition-none ${
          entrando ? 'invisible h-0 opacity-0 lg:h-auto lg:w-0' : 'flex-1 px-5 py-8 sm:px-10 lg:w-[46%] lg:flex-none lg:px-14 xl:px-[72px]'
        }`}
      >
        <Link href="/" aria-label="ContabFlow, ir al inicio" className="w-fit rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0B57B8]">
          <Image src="/imagenes/contabflow-logo-grande.webp" alt="ContabFlow" width={900} height={143} priority className="h-auto w-[320px] max-w-full lg:w-[400px]" />
        </Link>
        <main className="my-auto w-full max-w-[420px] py-8">
          {/* useSearchParams (?next=) necesita Suspense en Next 15 */}
          <Suspense fallback={null}>
            <LoginForm modo={modo} onModo={setModo} onEntrar={() => setEntrando(true)} />
          </Suspense>
        </main>
        <footer className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-[#526077]">
          <span>
            ¿Eres nuevo?{' '}
            <Link href="/signup" className="font-semibold text-[#0B57B8] hover:underline">
              Crea tu cuenta
            </Link>
          </span>
          <Link href="/contacto" className="font-semibold text-[#0B57B8] hover:underline">
            ¿No puedes entrar?
          </Link>
          <Link href="/terminos" className="hover:underline">
            Términos
          </Link>
          <Link href="/privacidad" className="hover:underline">
            Privacidad
          </Link>
        </footer>
      </div>
      <LoginShowcase modo={modo} entrando={entrando} />
    </div>
  );
}
