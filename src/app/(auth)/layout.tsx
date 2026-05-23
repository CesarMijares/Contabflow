import Image from 'next/image';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import { Logo } from '@/components/icons/logo';
import { CheckCircle2, ShieldCheck, Sparkles } from 'lucide-react';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const authBg = PlaceHolderImages.find((img) => img.id === 'auth-background');

  return (
    <div className="h-screen overflow-hidden bg-slate-100 font-body text-slate-950">
      <div className="grid h-screen lg:grid-cols-[1.15fr_0.85fr]">
        <aside className="relative hidden h-screen overflow-hidden lg:flex">
          {authBg && (
            <Image
              src={authBg.imageUrl}
              alt={authBg.description}
              fill
              className="object-cover"
              data-ai-hint={authBg.imageHint}
              priority
            />
          )}
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(15,23,42,0.2),rgba(15,23,42,0.72))]" />
          <div className="absolute inset-0 bg-[linear-gradient(120deg,rgba(37,99,235,0.82),rgba(29,78,216,0.48),rgba(15,23,42,0.78))]" />

          <div className="relative z-10 flex h-screen w-full flex-col justify-between px-8 py-7 xl:px-14 xl:py-9">
            <div className="flex items-center gap-3">
              <Logo
                className="w-full max-w-[230px]"
                imageClassName="mix-blend-multiply brightness-110 contrast-110"
                width={230}
                height={88}
                priority
              />
            </div>

            <div className="max-w-2xl space-y-5">
              <div className="space-y-3">
                <p className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-white/10 px-3 py-1.5 text-sm font-medium text-white/88 backdrop-blur-sm">
                  <Sparkles className="h-4 w-4" />
                  Operación contable centralizada
                </p>
                <div className="space-y-2">
                  <h1 className="max-w-[720px] text-4xl font-semibold leading-[1.08] text-white xl:text-[3.25rem]">
                    <span className="block">Mantén la operación financiera clara,</span>
                    <span className="block">ordenada y lista para decidir.</span>
                  </h1>
                  <p className="max-w-xl text-base leading-6 text-white/78 xl:text-lg xl:leading-7">
                    Accede a tus procesos, reportes y movimientos desde una sola vista con un flujo más limpio para el equipo contable.
                  </p>
                </div>
              </div>

              <div className="grid max-w-xl gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-white/18 bg-white/10 p-3 backdrop-blur-sm">
                  <ShieldCheck className="mb-2 h-5 w-5 text-emerald-300" />
                  <p className="text-sm font-medium text-white">Acceso protegido</p>
                  <p className="mt-1 text-sm leading-6 text-white/72">Control de usuarios y permisos.</p>
                </div>
                <div className="rounded-md border border-white/18 bg-white/10 p-3 backdrop-blur-sm">
                  <CheckCircle2 className="mb-2 h-5 w-5 text-sky-300" />
                  <p className="text-sm font-medium text-white">Procesos consistentes</p>
                  <p className="mt-1 text-sm leading-6 text-white/72">Asientos, tesorería y reportes en continuidad.</p>
                </div>
                <div className="rounded-md border border-white/18 bg-white/10 p-3 backdrop-blur-sm">
                  <Sparkles className="mb-2 h-5 w-5 text-amber-300" />
                  <p className="text-sm font-medium text-white">Visibilidad diaria</p>
                  <p className="mt-1 text-sm leading-6 text-white/72">Datos listos para seguimiento operativo.</p>
                </div>
              </div>
            </div>

            <div className="max-w-xl rounded-md border border-white/18 bg-white/10 p-4 backdrop-blur-md">
              <blockquote className="space-y-2">
                <p className="text-base leading-7 text-white xl:text-lg">
                  &ldquo;Ahora el equipo puede entrar, revisar la operación y avanzar sin perder tiempo buscando información.&rdquo;
                </p>
                <footer className="text-sm font-medium text-white/72">Sofía Davis, Dirección Financiera</footer>
              </blockquote>
            </div>
          </div>
        </aside>

        <main className="flex h-screen items-center justify-center overflow-hidden bg-[linear-gradient(180deg,#f8fafc_0%,#eef4ff_100%)] px-4 py-4 sm:px-6 lg:px-10">
          <div className="w-full max-w-xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
