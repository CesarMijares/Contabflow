import { Logo } from '@/components/icons/logo';

export default function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-muted/40 font-body">
       <div className="absolute top-8 flex items-center gap-2 font-headline text-lg font-bold">
          <Logo className="h-6 w-6" />
          <span>
            <span className="text-[#4CAF50]">Contab</span>
            <span className="text-primary">Flow</span>
          </span>
        </div>
      {children}
    </div>
  );
}
