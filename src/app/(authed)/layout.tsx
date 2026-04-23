'use client';

import { SidebarProvider } from '@/components/ui/sidebar';
import { MainSidebar } from '@/components/layout/main-sidebar';
import { UserNav } from '@/components/layout/user-nav';
import { Button } from '@/components/ui/button';
import { Bell, HelpCircle, Calendar, Clock, PanelLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useInactivityTimeout } from '@/hooks/use-inactivity-timeout';
import { LockScreen } from '@/components/auth/lock-screen';
import { AuthGuard } from '@/components/auth/auth-guard';
import { useAuth } from '@/contexts/auth-context';
import { useDoc, useFirebase, useMemoFirebase } from '@/firebase';
import { doc } from 'firebase/firestore';
import { Skeleton } from '@/components/ui/skeleton';
import { InteractiveTour } from '@/components/onboarding/interactive-tour';

type Company = { id: string; name: string; plan: string };

export default function AuthedLayout({ children }: { children: React.ReactNode }) {
  const [currentDateTime, setCurrentDateTime] = useState<Date | null>(null);
  const [isLocked, setIsLocked]       = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [tourOpenSignal, setTourOpenSignal] = useState(0);

  const { userProfile } = useAuth();
  const { firestore }   = useFirebase();

  const companyDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId);
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: company, isLoading: isCompanyLoading } = useDoc<Company>(companyDocRef);

  useInactivityTimeout(() => setIsLocked(true), 10 * 60 * 1000);

  useEffect(() => {
    setCurrentDateTime(new Date());
    const timer = setInterval(() => setCurrentDateTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <AuthGuard>
      {/* SidebarProvider se mantiene para que useSidebar() no crashee en otros componentes */}
      <SidebarProvider>
        <div className="flex min-h-screen w-full bg-background">

            {/* Overlay mobile */}
            {sidebarOpen && (
              <div
                className="fixed inset-0 z-20 bg-black/50 md:hidden"
                onClick={() => setSidebarOpen(false)}
              />
            )}

            {/* Sidebar */}
            <aside
              className={[
                'fixed inset-y-0 left-0 z-30 flex flex-col',
                'w-64 bg-white border-r border-gray-200',
                'transition-transform duration-200 ease-in-out',
                sidebarOpen ? 'translate-x-0' : '-translate-x-full',
              ].join(' ')}
            >
              <MainSidebar />
            </aside>

            {/* Contenido principal */}
            <div
              className={[
                'flex flex-1 flex-col min-w-0 min-h-screen',
                'transition-all duration-200 ease-in-out',
                sidebarOpen ? 'md:ml-64' : 'ml-0',
              ].join(' ')}
            >
              {isLocked && <LockScreen onUnlock={() => setIsLocked(false)} />}

              {/* Header */}
              <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-sm sm:px-6">

                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  onClick={() => setSidebarOpen(v => !v)}
                >
                  <PanelLeft className="h-5 w-5" />
                </Button>

                <div className="hidden h-5 w-px bg-border md:block" />

                <div className="hidden items-center gap-4 text-sm text-muted-foreground lg:flex">
                  {currentDateTime && (
                    <>
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4" />
                        <span className="font-medium text-foreground">
                          {format(currentDateTime, 'PPP', { locale: es })}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4" />
                        <span className="font-medium text-foreground">
                          {format(currentDateTime, 'hh:mm:ss a', { locale: es })}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                <div className="flex-1" />

                <div className="hidden text-sm capitalize text-muted-foreground md:block">
                  Plan Actual:{' '}
                  {isCompanyLoading ? (
                    <Skeleton className="inline-block h-4 w-16" />
                  ) : (
                    <span className="font-semibold text-foreground">
                      {company?.plan || 'Trial'}
                    </span>
                  )}
                </div>

                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full"
                  data-tour="header-help"
                  onClick={() => setTourOpenSignal((current) => current + 1)}
                >
                  <HelpCircle className="h-5 w-5" />
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="relative h-8 w-8 rounded-full">
                      <Bell className="h-5 w-5" />
                      <div className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white">
                        3
                      </div>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-80" align="end">
                    <DropdownMenuLabel>Notificaciones</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="flex flex-col items-start gap-1">
                      <div className="font-semibold">Factura vencida</div>
                      <div className="text-xs text-muted-foreground">Factura #001-234 vence hoy</div>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="flex flex-col items-start gap-1">
                      <div className="font-semibold">Conciliación pendiente</div>
                      <div className="text-xs text-muted-foreground">5 movimientos sin conciliar</div>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="flex flex-col items-start gap-1">
                      <div className="font-semibold">Cierre mensual</div>
                      <div className="text-xs text-muted-foreground">El periodo Dic-2024 está listo para cerrar</div>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="justify-center text-primary hover:!text-primary">
                      Ver todas las notificaciones
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <UserNav />
              </header>

              <div className="flex-1 overflow-auto">{children}</div>
              <InteractiveTour manualOpenSignal={tourOpenSignal} />
            </div>
          </div>
      </SidebarProvider>
    </AuthGuard>
  );
}
