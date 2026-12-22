import Image from 'next/image';

/** Alta de la primera empresa, justo después de crear la cuenta. */
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen w-full flex-col bg-white px-5 py-8 font-body text-[#0A1B33] [color-scheme:light] sm:px-10 lg:px-14">
      <Image src="/imagenes/contabflow-logo-grande.webp" alt="ContabFlow" width={900} height={143} priority className="h-auto w-[320px] max-w-full lg:w-[400px]" />
      <main className="m-auto w-full max-w-[420px] py-8">{children}</main>
    </div>
  );
}
