'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { HelpBrowser } from '@/components/help/help-center';
import { useShowFirstSteps } from '@/components/onboarding/first-steps';

/** Centro de ayuda a pantalla completa (ítem 51). /ayuda?articulo=firma abre ese artículo. */
function AyudaContenido() {
  const params = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const mostrarGuia = useShowFirstSteps();
  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Centro de ayuda</h1>
            <p className="text-sm text-muted-foreground">Guías cortas por módulo · también desde el botón «?» de cualquier pantalla</p>
          </div>
        </div>
        <Button
          variant="outline"
          onClick={async () => {
            if (await mostrarGuia()) router.push('/dashboard');
            else toast({ variant: 'destructive', title: 'No se pudo mostrar la guía' });
          }}
        >
          Primeros pasos: mostrar la guía
        </Button>
      </header>
      <main className="flex-1 overflow-auto p-4 sm:p-6">
        <Card className="mx-auto h-[calc(100vh-9rem)] max-w-3xl overflow-hidden">
          <CardContent className="h-full p-0">
            <HelpBrowser initialArticle={params.get('articulo')} />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

export default function AyudaPage() {
  return (
    <Suspense fallback={null}>
      <AyudaContenido />
    </Suspense>
  );
}
