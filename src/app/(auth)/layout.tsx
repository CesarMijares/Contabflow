import Image from 'next/image';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import { Logo } from '@/components/icons/logo';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const authBg = PlaceHolderImages.find((img) => img.id === 'auth-background');

  return (
    <div className="flex min-h-screen w-full font-body">
      <div className="relative hidden w-1/2 flex-col items-start justify-between bg-primary p-8 text-primary-foreground lg:flex">
        <div className="flex items-center gap-2 font-headline text-lg font-bold">
          <Logo className="h-6 w-6" />
          <span>
            <span className="text-[#4CAF50]">Contab</span>
            <span className="text-white">Flow</span>
          </span>
        </div>
        {authBg && (
          <Image
            src={authBg.imageUrl}
            alt={authBg.description}
            width={800}
            height={1200}
            className="absolute right-0 top-1/2 -translate-y-1/2 h-[calc(100%-10rem)] w-auto rounded-3xl object-cover"
            data-ai-hint={authBg.imageHint}
            priority
          />
        )}
        <div className="z-10 mt-auto rounded-lg border border-primary-foreground/20 bg-primary-foreground/10 p-4 backdrop-blur-sm">
          <blockquote className="space-y-2">
            <p className="text-lg">
              &ldquo;Esta plataforma ha revolucionado nuestros informes financieros, haciendo que todo sea claro y procesable.&rdquo;
            </p>
            <footer className="text-sm">Sofía Davis, CEO de TechCorp</footer>
          </blockquote>
        </div>
      </div>
      <div className="flex w-full items-center justify-center p-4 lg:w-1/2">
        {children}
      </div>
    </div>
  );
}
