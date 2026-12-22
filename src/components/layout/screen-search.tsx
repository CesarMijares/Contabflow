'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Search } from 'lucide-react';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/contexts/auth-context';
import { useCompanyAccess } from '@/hooks/use-company-access';
import { evaluateAccess } from '@/lib/access-control';
import { NAV_GROUPS, matchScore } from '@/lib/navigation';

const PANTALLAS = NAV_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, grupo: g.label })));
const POR_RUTA = new Map(PANTALLAS.map((p) => [p.href, p]));

/** Buscador de pantallas: botón en la barra superior y Ctrl + K (Cmd + K en Mac). */
export function ScreenSearch() {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const { plan, role, subscriptionStatus, companyStatus } = useCompanyAccess();
  const { userProfile } = useAuth();
  const esEstudio = (userProfile?.companyIds?.length ?? 0) >= 2;

  useEffect(() => {
    const atajo = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAbierto((v) => !v);
      }
    };
    window.addEventListener('keydown', atajo);
    return () => window.removeEventListener('keydown', atajo);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Buscar una pantalla"
        aria-keyshortcuts="Control+K Meta+K"
        className="flex h-9 shrink-0 items-center gap-2 rounded-[5px] border bg-muted/60 px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:w-64"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden flex-1 truncate text-left sm:block">Buscar una pantalla</span>
        <kbd className="hidden rounded border bg-background px-1.5 font-body text-xs sm:block">Ctrl K</kbd>
      </button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="top-[12%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0">
          <DialogTitle className="sr-only">Buscar una pantalla</DialogTitle>
          <DialogDescription className="sr-only">Escribe, elige con las flechas y pulsa Enter.</DialogDescription>
          <Command
            filter={(href, consulta) => {
              const p = POR_RUTA.get(href);
              return p ? matchScore(p.label, `${p.grupo} ${p.busca ?? ''}`, consulta) : 0;
            }}
          >
            <CommandInput placeholder="Ej.: retención, 104, kardex…" className="h-12 pr-8 text-base" />
            <CommandList className="max-h-[min(420px,60vh)] p-1.5">
              <CommandEmpty>No hay ninguna pantalla con ese nombre.</CommandEmpty>
              {PANTALLAS.filter((p) => p.href !== '/estudio' || esEstudio).map((p) => {
                const { allowed } = evaluateAccess(p.href, { role, plan, subscriptionStatus, companyStatus });
                return (
                  <CommandItem
                    key={p.href}
                    value={p.href}
                    // Una pantalla bloqueada también se abre: ahí se explica qué plan o rol necesita.
                    onSelect={() => {
                      setAbierto(false);
                      router.push(p.href);
                    }}
                    className="min-h-10 gap-2 px-3 text-[15px]"
                  >
                    <span className="flex-1">{p.label}</span>
                    {!allowed && <Lock className="h-4 w-4 text-muted-foreground" aria-label="No disponible en tu plan o rol" />}
                    <span className="text-sm text-muted-foreground">{p.grupo}</span>
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
