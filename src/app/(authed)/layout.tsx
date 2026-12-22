'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AlertTriangle, Bell, Building, Calendar, Clock, HelpCircle, PanelLeft, ShieldAlert } from 'lucide-react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useAuth } from '@/contexts/auth-context';
import { useCompanyAccess } from '@/hooks/use-company-access';
import { useInactivityTimeout } from '@/hooks/use-inactivity-timeout';
import { formatPlanName } from '@/lib/access-control';
import { formatPlanDate, getRemainingPlanDays, isPlanExpired } from '@/lib/billing';
import { AuthGuard } from '@/components/auth/auth-guard';
import { LockScreen } from '@/components/auth/lock-screen';
import { MainSidebar } from '@/components/layout/main-sidebar';
import { ScreenSearch } from '@/components/layout/screen-search';
import { UserNav } from '@/components/layout/user-nav';
import { InteractiveTour } from '@/components/onboarding/interactive-tour';
import { HelpCenter } from '@/components/help/help-center';
import { LegalAcceptanceDialog } from '@/components/legal/legal-acceptance-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SidebarProvider } from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LEGAL_DOCUMENTS } from '@/lib/legal';

type Company = {
  id: string;
  name: string;
  plan?: string;
  planExpiresAt?: unknown;
};

type CompanyNotification = {
  id: string;
  title: string;
  description: string;
  href?: string;
  isActive?: boolean;
  readBy?: string[];
};

export default function AuthedLayout({ children }: { children: React.ReactNode }) {
  const [currentDateTime, setCurrentDateTime] = useState<Date | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  // null = automático: abierto en escritorio (≥768 px) y cerrado en el celular, sin parpadeo.
  // true/false = el usuario lo abrió o cerró a mano.
  const [sidebarOpen, setSidebarOpen] = useState<boolean | null>(null);
  const [tourOpenSignal, setTourOpenSignal] = useState(0);
  const pathname = usePathname();

  // En el celular, el menú se cierra al cambiar de página (por ejemplo, al tocar una opción).
  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches) return;
    setSidebarOpen((current) => (current === true ? null : current));
  }, [pathname]);

  const { user, userProfile, refreshUserProfile } = useAuth();
  const { access, isLoading: isAccessLoading } = useCompanyAccess(pathname);
  const [company, setCompany] = useState<Company | null>(null);
  const [storedNotifications, setStoredNotifications] = useState<CompanyNotification[]>([]);
  const [isCompanyLoading, setIsCompanyLoading] = useState(true);

  const loadAppShell = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId) {
      setCompany(null);
      setStoredNotifications([]);
      setIsCompanyLoading(false);
      return;
    }

    try {
      setIsCompanyLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/app-shell?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar la empresa activa.');
      }
      setCompany(result.company as Company);
      setStoredNotifications((result.notifications ?? []) as CompanyNotification[]);
    } catch {
      setCompany(null);
      setStoredNotifications([]);
    } finally {
      setIsCompanyLoading(false);
    }
  }, [user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadAppShell();
  }, [loadAppShell]);

  const remainingPlanDays = getRemainingPlanDays(company?.planExpiresAt);
  const planExpired = isPlanExpired(company?.planExpiresAt);
  const unreadStoredNotifications = useMemo(
    () =>
      (storedNotifications ?? []).filter(
        (notification) =>
          notification.isActive !== false &&
          (!user?.uid || !(notification.readBy ?? []).includes(user.uid))
      ),
    [storedNotifications, user?.uid]
  );
  const notificationItems = unreadStoredNotifications;
  const needsLegalAcceptance = Boolean(
    user &&
      userProfile &&
      (userProfile.legalAcceptedVersion !== LEGAL_DOCUMENTS.termsVersion ||
        userProfile.privacyAcceptedVersion !== LEGAL_DOCUMENTS.privacyVersion)
  );

  useEffect(() => {
    const handleNotificationsRead = (event: Event) => {
      if (!user?.uid) return;

      const detail = (event as CustomEvent<{ notificationIds?: string[] }>).detail;
      const notificationIds = new Set((detail?.notificationIds ?? []).filter(Boolean));
      if (notificationIds.size === 0) return;

      setStoredNotifications((current) =>
        current.map((notification) =>
          notificationIds.has(notification.id)
            ? {
                ...notification,
                readBy: Array.from(new Set([...(notification.readBy ?? []), user.uid])),
              }
            : notification
        )
      );
    };

    window.addEventListener('contabflow:notifications-read', handleNotificationsRead);
    return () => {
      window.removeEventListener('contabflow:notifications-read', handleNotificationsRead);
    };
  }, [user?.uid]);

  const markNotificationRead = async (notificationId?: string) => {
    if (!userProfile?.activeCompanyId || !user || !notificationId) return;

    try {
      const token = await user.getIdToken();
      await fetch('/api/notificaciones/read', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId: userProfile.activeCompanyId,
          notificationId,
        }),
      });
      setStoredNotifications((current) =>
        current.map((notification) =>
          notification.id === notificationId
            ? {
                ...notification,
                readBy: Array.from(new Set([...(notification.readBy ?? []), user.uid])),
              }
            : notification
        )
      );
    } catch {
      // Notification read state should not block navigation.
    }
  };

  const acceptLegalDocuments = async () => {
    if (!user) return;

    const token = await user.getIdToken();
    const response = await fetch('/api/auth/profile', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'accept-legal',
        termsVersion: LEGAL_DOCUMENTS.termsVersion,
        privacyVersion: LEGAL_DOCUMENTS.privacyVersion,
      }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(result?.error || 'No se pudo registrar la aceptación legal.');
    }

    await refreshUserProfile();
  };

  useInactivityTimeout(() => setIsLocked(true), 10 * 60 * 1000);

  useEffect(() => {
    setCurrentDateTime(new Date());
    const timer = setInterval(() => setCurrentDateTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <AuthGuard>
      <SidebarProvider>
        <div className="flex min-h-screen w-full bg-background">
          {sidebarOpen === true ? (
            <div
              className="fixed inset-0 z-20 bg-black/50 md:hidden"
              onClick={() => setSidebarOpen(false)}
            />
          ) : null}

          <aside
            className={[
              'fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r border-gray-200 bg-white',
              'transition-transform duration-200 ease-in-out',
              sidebarOpen === null
                ? '-translate-x-full md:translate-x-0'
                : sidebarOpen
                  ? 'translate-x-0'
                  : '-translate-x-full',
            ].join(' ')}
          >
            <MainSidebar />
          </aside>

          <div
            className={[
              'flex min-h-screen min-w-0 flex-1 flex-col transition-all duration-200 ease-in-out',
              sidebarOpen === false ? 'ml-0' : 'md:ml-64',
            ].join(' ')}
          >
            {isLocked ? <LockScreen onUnlock={() => setIsLocked(false)} /> : null}

            <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-sm sm:px-6">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                aria-label="Mostrar u ocultar el menú"
                onClick={() =>
                  setSidebarOpen((current) => {
                    const visible = current ?? window.matchMedia('(min-width: 768px)').matches;
                    return !visible;
                  })
                }
              >
                <PanelLeft className="h-5 w-5" />
              </Button>

              <ScreenSearch />

              <div className="hidden items-center gap-4 text-sm text-muted-foreground 2xl:flex">
                {currentDateTime ? (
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
                    <div className="flex min-w-0 items-center gap-2">
                      <Building className="h-4 w-4" />
                      <span>Empresa:</span>
                      {isCompanyLoading ? (
                        <Skeleton className="h-4 w-28" />
                      ) : (
                        <span className="max-w-[220px] truncate font-medium text-foreground">
                          {company?.name || 'Sin empresa activa'}
                        </span>
                      )}
                    </div>
                  </>
                ) : null}
              </div>

              <div className="flex-1" />

              <div className="hidden text-right text-sm text-muted-foreground md:block">
                <div className="capitalize">
                  Plan actual:{' '}
                  {isCompanyLoading ? (
                    <Skeleton className="inline-block h-4 w-16" />
                  ) : (
                    <span className="font-semibold text-foreground">
                      {formatPlanName(((company?.plan as 'trial' | 'basic' | 'pro' | 'enterprise' | undefined) ?? 'trial'))}
                    </span>
                  )}
                </div>
                {!isCompanyLoading && company?.planExpiresAt ? (
                  <div className={planExpired ? 'text-red-600' : 'text-muted-foreground'}>
                    {planExpired
                      ? `Vencido el ${formatPlanDate(company.planExpiresAt)}`
                      : `Vence ${formatPlanDate(company.planExpiresAt)}${remainingPlanDays !== null ? ` - ${remainingPlanDays} días` : ''}`}
                  </div>
                ) : null}
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full" data-tour="header-help" aria-label="Ayuda y soporte">
                    <HelpCircle className="h-5 w-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link href="/ayuda">Centro de ayuda</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/soporte">Soporte</Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setTourOpenSignal((current) => current + 1)}>Repetir el recorrido</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="relative h-8 w-8 rounded-full" aria-label="Notificaciones">
                    <Bell className="h-5 w-5" />
                    {notificationItems.length > 0 ? (
                      <div className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white">
                        {notificationItems.length}
                      </div>
                    ) : null}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-80" align="end">
                  <DropdownMenuLabel>Notificaciones</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {notificationItems.length === 0 ? (
                    <div className="px-3 py-4 text-sm text-muted-foreground">
                      No hay notificaciones nuevas.
                    </div>
                  ) : (
                    notificationItems.map((notification) => (
                      <DropdownMenuItem key={notification.id} asChild>
                        <Link
                          href={notification.href || '/pricing'}
                          className="flex flex-col items-start gap-1"
                          onClick={() => void markNotificationRead(notification.id)}
                        >
                          <div className="font-semibold">{notification.title}</div>
                          <div className="text-xs text-muted-foreground">
                            {notification.description}
                          </div>
                        </Link>
                      </DropdownMenuItem>
                    ))
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild className="justify-center text-primary hover:!text-primary">
                    <Link href="/notificaciones">Ver notificaciones</Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <UserNav />
            </header>

            <div className="flex-1 overflow-auto">
              {!isAccessLoading && access && !access.allowed ? (
                <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-6">
                  <div className="w-full max-w-2xl rounded-lg border bg-card p-8 shadow-sm">
                    <div className="mb-4 flex items-center gap-3">
                      <div className="rounded-lg bg-amber-100 p-3 text-amber-700">
                        {access.reason?.includes('rol') ? (
                          <ShieldAlert className="h-6 w-6" />
                        ) : (
                          <AlertTriangle className="h-6 w-6" />
                        )}
                      </div>
                      <div>
                        <h2 className="text-xl font-semibold text-foreground">Acceso bloqueado</h2>
                        <p className="text-sm text-muted-foreground">
                          No puedes usar este módulo con la configuración actual de tu empresa.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-lg bg-muted/50 p-4 text-sm">
                      <p className="text-foreground">
                        <span className="font-semibold">Módulo:</span> {access.rule.label}
                      </p>
                      <p className="text-foreground">
                        <span className="font-semibold">Plan mínimo:</span> {formatPlanName(access.rule.minPlan)}
                      </p>
                      <p className="text-foreground">
                        <span className="font-semibold">Motivo:</span> {access.reason}
                      </p>
                    </div>

                    <div className="mt-6 flex flex-wrap gap-3">
                      <Button asChild>
                        <Link href="/dashboard">Volver al resumen</Link>
                      </Button>
                      <Button asChild variant="outline">
                        <Link href="/pricing">Ver planes</Link>
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                children
              )}
            </div>

            {!needsLegalAcceptance ? <HelpCenter /> : null}
            <InteractiveTour
              manualOpenSignal={tourOpenSignal}
              blocked={needsLegalAcceptance}
            />
            <LegalAcceptanceDialog
              open={needsLegalAcceptance}
              onAccept={acceptLegalDocuments}
            />
          </div>
        </div>
      </SidebarProvider>
    </AuthGuard>
  );
}
