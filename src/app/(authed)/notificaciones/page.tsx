'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CheckCheck, CircleAlert, CircleCheck, Clock } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { cn } from '@/lib/utils';

type CompanyNotification = {
  id: string;
  title: string;
  description: string;
  href?: string;
  severity?: 'info' | 'warning' | 'critical' | string;
  isActive?: boolean;
  readBy?: string[];
  createdAt?: string | null;
};

function formatNotificationDate(value: CompanyNotification['createdAt']) {
  if (!value) return 'Sin fecha';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Sin fecha';

  return parsed.toLocaleString('es-EC', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function severityClasses(severity?: string) {
  switch (severity) {
    case 'critical':
      return 'border-red-200 bg-red-50 text-red-700';
    case 'warning':
      return 'border-amber-200 bg-amber-50 text-amber-700';
    default:
      return 'border-blue-200 bg-blue-50 text-blue-700';
  }
}

function notifyHeaderRead(notificationIds: string[]) {
  window.dispatchEvent(
    new CustomEvent('contabflow:notifications-read', {
      detail: { notificationIds },
    })
  );
}

export default function NotificacionesPage() {
  const { user, userProfile } = useAuth();
  const [notifications, setNotifications] = useState<CompanyNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId) {
      setNotifications([]);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/notificaciones?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cargar las notificaciones.');
      }
      setNotifications((result?.notifications ?? []) as CompanyNotification[]);
    } finally {
      setIsLoading(false);
    }
  }, [user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const activeNotifications = useMemo(
    () => (notifications ?? []).filter((notification) => notification.isActive !== false),
    [notifications]
  );

  const unreadNotifications = useMemo(
    () =>
      activeNotifications.filter(
        (notification) => user?.uid && !(notification.readBy ?? []).includes(user.uid)
      ),
    [activeNotifications, user?.uid]
  );

  const markRead = async (notificationId: string) => {
    if (!userProfile?.activeCompanyId || !user) return;

    const token = await user.getIdToken();
    const response = await fetch('/api/notificaciones/read', {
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
    if (!response.ok) return;

    setNotifications((current) =>
      current.map((notification) =>
        notification.id === notificationId
          ? {
              ...notification,
              readBy: Array.from(new Set([...(notification.readBy ?? []), user.uid])),
            }
          : notification
      )
    );
    notifyHeaderRead([notificationId]);
  };

  const markAllRead = async () => {
    if (!userProfile?.activeCompanyId || !user || unreadNotifications.length === 0) return;

    const token = await user.getIdToken();
    const notificationIds = unreadNotifications.map((notification) => notification.id);
    const response = await fetch('/api/notificaciones/read', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        companyId: userProfile.activeCompanyId,
        notificationIds,
      }),
    });
    if (!response.ok) return;

    const unreadIds = new Set(notificationIds);
    setNotifications((current) =>
      current.map((notification) =>
        unreadIds.has(notification.id)
          ? {
              ...notification,
              readBy: Array.from(new Set([...(notification.readBy ?? []), user.uid])),
            }
          : notification
      )
    );
    notifyHeaderRead(notificationIds);
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div>
            <h1 className="font-headline text-2xl font-semibold text-foreground">Notificaciones</h1>
            <p className="text-sm text-muted-foreground">
              Avisos operativos y alertas comerciales de la empresa activa.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          onClick={() => void markAllRead()}
          disabled={unreadNotifications.length === 0}
        >
          <CheckCheck className="mr-2 h-4 w-4" />
          Marcar todas como leidas
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="flex items-center justify-between p-4">
                <div>
                  <p className="text-sm text-muted-foreground">Total</p>
                  <p className="text-2xl font-bold">{activeNotifications.length}</p>
                </div>
                <Bell className="h-6 w-6 text-primary" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-4">
                <div>
                  <p className="text-sm text-muted-foreground">No leidas</p>
                  <p className="text-2xl font-bold">{unreadNotifications.length}</p>
                </div>
                <CircleAlert className="h-6 w-6 text-amber-500" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-4">
                <div>
                  <p className="text-sm text-muted-foreground">Leidas</p>
                  <p className="text-2xl font-bold">
                    {Math.max(activeNotifications.length - unreadNotifications.length, 0)}
                  </p>
                </div>
                <CircleCheck className="h-6 w-6 text-emerald-500" />
              </CardContent>
            </Card>
          </div>

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : activeNotifications.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 p-12 text-center">
                <Bell className="h-10 w-10 text-muted-foreground" />
                <div>
                  <h2 className="text-lg font-semibold">No hay notificaciones</h2>
                  <p className="text-sm text-muted-foreground">
                    Los avisos de billing y operacion apareceran aqui.
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {activeNotifications.map((notification) => {
                const isUnread = user?.uid && !(notification.readBy ?? []).includes(user.uid);

                return (
                  <Card
                    key={notification.id}
                    className={cn(
                      'border transition-colors',
                      isUnread ? 'bg-white shadow-sm' : 'bg-muted/30'
                    )}
                  >
                    <CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:justify-between">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-semibold text-foreground">{notification.title}</h2>
                          <Badge variant="outline" className={severityClasses(notification.severity)}>
                            {notification.severity || 'info'}
                          </Badge>
                          {isUnread ? <Badge>Nuevo</Badge> : null}
                        </div>
                        <p className="text-sm text-muted-foreground">{notification.description}</p>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Clock className="h-3.5 w-3.5" />
                          {formatNotificationDate(notification.createdAt)}
                        </div>
                      </div>
                      {isUnread ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void markRead(notification.id)}
                          className="shrink-0"
                        >
                          Marcar leida
                        </Button>
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
