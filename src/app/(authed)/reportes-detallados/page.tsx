import { SidebarTrigger } from '@/components/ui/sidebar';

export default function ReportesDetalladosPage() {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <h1 className="font-headline text-2xl font-semibold">Reportes Detallados</h1>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="text-center">
          <h2 className="font-headline text-xl font-medium">Próximamente</h2>
          <p className="text-muted-foreground">
            Esta sección está en construcción.
          </p>
        </div>
      </main>
    </div>
  );
}
