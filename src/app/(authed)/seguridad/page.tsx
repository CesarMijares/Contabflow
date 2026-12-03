'use client';

import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Clock,
  Download,
  KeyRound,
  Laptop,
  LogOut,
  MapPin,
  Monitor,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { MfaCard } from '@/components/auth/mfa-card';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { updateCurrentUserPassword } from '@/lib/firebase-auth-client';

type SecuritySession = {
  id: string;
  status: string;
  device?: {
    type?: string;
    os?: string;
    browser?: string;
    userAgent?: string;
  };
  network?: {
    ip?: string | null;
    country?: string | null;
    region?: string | null;
    city?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  };
  displayLocation?: string | null;
  preciseLocation?: {
    label?: string | null;
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number | null;
    isPreciseWithinFiveMeters?: boolean;
  } | null;
  firstSeenAt?: string | null;
  lastSeenAt?: string | null;
  closedAt?: string | null;
  revokedAt?: string | null;
  expiredAt?: string | null;
};

type SecurityEvent = {
  id: string;
  action: string;
  description: string;
  sessionId?: string;
  createdAt?: string | null;
};

type SecurityAlerts = {
  notifyNewLogin: boolean;
  notifyDifferentLocation: boolean;
  notifySessionRevoked: boolean;
};

type SecurityPolicy = {
  inactivityHours: number;
  maxActiveSessions: number;
  blockSimultaneousSessions: boolean;
  mfaRequired: boolean;
};

const SESSION_ID_KEY = 'contabflow:session-id';
const DEFAULT_ALERTS: SecurityAlerts = {
  notifyNewLogin: true,
  notifyDifferentLocation: true,
  notifySessionRevoked: true,
};
const DEFAULT_POLICY: SecurityPolicy = {
  inactivityHours: 72,
  maxActiveSessions: 5,
  blockSimultaneousSessions: false,
  mfaRequired: false,
};

function getCurrentSessionId() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(SESSION_ID_KEY) || '';
}

function formatDate(value?: string | null) {
  if (!value) return 'Sin fecha';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatLocation(session: SecuritySession) {
  if (session.displayLocation) return session.displayLocation;
  if (session.preciseLocation?.label) return session.preciseLocation.label;
  if (session.preciseLocation?.latitude && session.preciseLocation?.longitude) {
    const accuracy = Number(session.preciseLocation.accuracyMeters ?? 0);
    return `GPS navegador (${accuracy > 0 ? `${Math.round(accuracy)} m` : 'sin precisión'})`;
  }
  const city = [session.network?.city, session.network?.region, session.network?.country].filter(Boolean).join(', ');
  return city || 'Ubicación no disponible';
}

function sessionDeviceIcon(type?: string) {
  return type === 'mobile' || type === 'tablet' ? Smartphone : Monitor;
}

function isMobileSession(session: SecuritySession) {
  const type = String(session.device?.type || '').toLowerCase();
  const userAgent = String(session.device?.userAgent || '').toLowerCase();
  return type === 'mobile' || type === 'tablet' || /android|iphone|ipad|mobile/.test(userAgent);
}

function sessionLocationTitle(session: SecuritySession) {
  const city = session.network?.city || session.preciseLocation?.label?.split(',')[0] || 'Ubicación';
  const ip = session.network?.ip || 'IP no disponible';
  return `${city} ${ip}`;
}

function sessionCountryLabel(session: SecuritySession) {
  return session.network?.country ? `Visto en ${session.network.country}` : 'País no disponible';
}

function sessionDeviceName(session: SecuritySession, currentSessionId: string) {
  if (session.id === currentSessionId) return 'Tu sesión actual';
  return `${session.device?.browser || 'Navegador'} en ${session.device?.os || 'sistema desconocido'}`;
}

function sessionCoordinates(session: SecuritySession) {
  const latitude = Number(session.preciseLocation?.latitude ?? session.network?.latitude);
  const longitude = Number(session.preciseLocation?.longitude ?? session.network?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

function mapEmbedUrl(session: SecuritySession) {
  const coordinates = sessionCoordinates(session);
  if (!coordinates) return null;
  const { latitude, longitude } = coordinates;
  const delta = 0.18;
  const bbox = [
    longitude - delta,
    latitude - delta,
    longitude + delta,
    latitude + delta,
  ].join('%2C');
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${latitude}%2C${longitude}`;
}

function csvCell(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function downloadCsv(fileName: string, rows: unknown[][]) {
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function SeguridadPage() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();
  const [sessions, setSessions] = useState<SecuritySession[]>([]);
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlerts>(DEFAULT_ALERTS);
  const [policy, setPolicy] = useState<SecurityPolicy>(DEFAULT_POLICY);
  const [canManagePolicy, setCanManagePolicy] = useState(false);
  const [selectedSession, setSelectedSession] = useState<SecuritySession | null>(null);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isSessionActionBusy, setIsSessionActionBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isPasswordSaving, setIsPasswordSaving] = useState(false);

  const activeCompanyId = userProfile?.activeCompanyId || '';
  const currentSessionId = useMemo(() => getCurrentSessionId(), []);

  const getToken = useCallback(async () => {
    if (!user) throw new Error('No autorizado.');
    return user.getIdToken();
  }, [user]);

  const loadSessions = useCallback(async () => {
    if (!user) {
      setSessions([]);
      setEvents([]);
      setIsLoadingSessions(false);
      return;
    }

    try {
      setIsLoadingSessions(true);
      const token = await getToken();
      const response = await fetch('/api/security/sessions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cargar las sesiones.');
      }
      setSessions((result.sessions ?? []) as SecuritySession[]);
      setEvents((result.events ?? []) as SecurityEvent[]);
    } catch (error: any) {
      setSessions([]);
      setEvents([]);
      toast({
        title: 'Seguridad',
        description: error.message || 'No se pudieron cargar las sesiones.',
        variant: 'destructive',
      });
    } finally {
      setIsLoadingSessions(false);
    }
  }, [getToken, toast, user]);

  const loadSettings = useCallback(async () => {
    if (!user) {
      setIsLoadingSettings(false);
      return;
    }

    try {
      setIsLoadingSettings(true);
      const token = await getToken();
      const query = activeCompanyId ? `?companyId=${encodeURIComponent(activeCompanyId)}` : '';
      const response = await fetch(`/api/security/settings${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar la configuración.');
      }
      setAlerts((result.alerts ?? DEFAULT_ALERTS) as SecurityAlerts);
      setPolicy((result.policy ?? DEFAULT_POLICY) as SecurityPolicy);
      setCanManagePolicy(Boolean(result.canManagePolicy));
    } catch (error: any) {
      setAlerts(DEFAULT_ALERTS);
      setPolicy(DEFAULT_POLICY);
      setCanManagePolicy(false);
      toast({
        title: 'Configuración de seguridad',
        description: error.message || 'No se pudo cargar la configuración.',
        variant: 'destructive',
      });
    } finally {
      setIsLoadingSettings(false);
    }
  }, [activeCompanyId, getToken, toast, user]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const saveAlerts = useCallback(async (nextAlerts: SecurityAlerts) => {
    if (!user) return;
    setAlerts(nextAlerts);
    setIsSavingSettings(true);
    try {
      const token = await getToken();
      const response = await fetch('/api/security/settings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'alerts', alerts: nextAlerts }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudieron guardar las alertas.');
      setAlerts((result.alerts ?? nextAlerts) as SecurityAlerts);
    } catch (error: any) {
      toast({
        title: 'Alertas no guardadas',
        description: error.message || 'No se pudieron guardar las alertas.',
        variant: 'destructive',
      });
      void loadSettings();
    } finally {
      setIsSavingSettings(false);
    }
  }, [getToken, loadSettings, toast, user]);

  const savePolicy = useCallback(async (nextPolicy: SecurityPolicy) => {
    if (!user || !activeCompanyId || !canManagePolicy) return;
    setPolicy(nextPolicy);
    setIsSavingSettings(true);
    try {
      const token = await getToken();
      const response = await fetch('/api/security/settings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'policy',
          companyId: activeCompanyId,
          policy: nextPolicy,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar la política.');
      setPolicy((result.policy ?? nextPolicy) as SecurityPolicy);
      void loadSessions();
    } catch (error: any) {
      toast({
        title: 'Política no guardada',
        description: error.message || 'No se pudo guardar la política.',
        variant: 'destructive',
      });
      void loadSettings();
    } finally {
      setIsSavingSettings(false);
    }
  }, [activeCompanyId, canManagePolicy, getToken, loadSessions, loadSettings, toast, user]);

  const revokeSession = useCallback(async (targetSessionId: string) => {
    if (!user || !currentSessionId) return;
    setIsSessionActionBusy(true);
    try {
      const token = await getToken();
      const response = await fetch('/api/security/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'revoke',
          sessionId: currentSessionId,
          targetSessionId,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo revocar la sesión.');
      setSelectedSession(null);
      toast({ title: 'Sesión revocada', description: 'Ese dispositivo saldrá al enviar el siguiente heartbeat.' });
      void loadSessions();
    } catch (error: any) {
      toast({
        title: 'No se pudo revocar',
        description: error.message || 'No se pudo revocar la sesión.',
        variant: 'destructive',
      });
    } finally {
      setIsSessionActionBusy(false);
    }
  }, [currentSessionId, getToken, loadSessions, toast, user]);

  const revokeOtherSessions = useCallback(async () => {
    if (!user || !currentSessionId) return;
    setIsSessionActionBusy(true);
    try {
      const token = await getToken();
      const response = await fetch('/api/security/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'revoke-others',
          sessionId: currentSessionId,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudieron cerrar las demás sesiones.');
      toast({ title: 'Sesiones revocadas', description: 'Todas las demás sesiones fueron revocadas.' });
      void loadSessions();
    } catch (error: any) {
      toast({
        title: 'No se pudo cerrar sesiones',
        description: error.message || 'No se pudieron cerrar las demás sesiones.',
        variant: 'destructive',
      });
    } finally {
      setIsSessionActionBusy(false);
    }
  }, [currentSessionId, getToken, loadSessions, toast, user]);

  const exportSecurityHistory = useCallback(() => {
    downloadCsv(`contabflow-seguridad-${hoyEcuador()}.csv`, [
      ['Fecha', 'Evento', 'Descripción', 'Sesión'],
      ...events.map((event) => [
        formatDate(event.createdAt),
        event.action,
        event.description,
        event.sessionId || '',
      ]),
    ]);
  }, [events]);

  const handlePasswordChange = useCallback(async () => {
    if (!user) return;

    if (!user.email) {
      toast({
        title: 'No se puede cambiar la contrasena',
        description: 'Tu cuenta no tiene correo disponible para reautenticacion.',
        variant: 'destructive',
      });
      return;
    }

    if (!currentPassword || !newPassword || !confirmPassword) {
      toast({
        title: 'Campos incompletos',
        description: 'Ingresa la contrasena actual, la nueva contrasena y su confirmacion.',
        variant: 'destructive',
      });
      return;
    }

    if (newPassword.length < 8) {
      toast({
        title: 'Contrasena muy corta',
        description: 'Usa al menos 8 caracteres para la nueva contrasena.',
        variant: 'destructive',
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      toast({
        title: 'Las contrasenas no coinciden',
        description: 'La confirmacion debe ser igual a la nueva contrasena.',
        variant: 'destructive',
      });
      return;
    }

    try {
      setIsPasswordSaving(true);
      await updateCurrentUserPassword(user, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({
        title: 'Contrasena actualizada',
        description: 'Tu contrasena fue cambiada correctamente.',
      });
    } catch (error: any) {
      const code = String(error?.code || '');
      const message = code.includes('wrong-password') || code.includes('invalid-credential')
        ? 'La contrasena actual no es correcta.'
        : code.includes('weak-password')
          ? 'La nueva contrasena es demasiado debil.'
          : 'No se pudo actualizar la contrasena. Vuelve a iniciar sesion si Firebase solicita reautenticacion.';
      toast({
        title: 'No se pudo actualizar',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setIsPasswordSaving(false);
    }
  }, [confirmPassword, currentPassword, newPassword, toast, user]);

  const activeSessions = sessions.filter((session) => session.status === 'active');
  const inactiveSessions = sessions.filter((session) => session.status !== 'active');
  const webSessions = sessions.filter((session) => !isMobileSession(session));
  const mobileSessions = sessions.filter(isMobileSession);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Seguridad</h1>
            <p className="text-sm text-muted-foreground">
              Controla sesiones, alertas y políticas de acceso.
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={() => void loadSessions()} disabled={isLoadingSessions}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Actualizar
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="rounded-[5px]">
              <CardHeader className="pb-2">
                <CardDescription>Sesiones activas</CardDescription>
                <CardTitle className="text-3xl">{isLoadingSessions ? <Skeleton className="h-9 w-16" /> : activeSessions.length}</CardTitle>
              </CardHeader>
            </Card>
            <Card className="rounded-[5px]">
              <CardHeader className="pb-2">
                <CardDescription>Expiración por inactividad</CardDescription>
                <CardTitle className="text-3xl">{isLoadingSettings ? <Skeleton className="h-9 w-24" /> : `${policy.inactivityHours} h`}</CardTitle>
              </CardHeader>
            </Card>
            <Card className="rounded-[5px]">
              <CardHeader className="pb-2">
                <CardDescription>Límite de dispositivos</CardDescription>
                <CardTitle className="text-3xl">{isLoadingSettings ? <Skeleton className="h-9 w-16" /> : policy.maxActiveSessions}</CardTitle>
              </CardHeader>
            </Card>
          </div>

          <MfaCard />

          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <KeyRound className="h-6 w-6 text-primary" />
              <div>
                <CardTitle className="font-headline text-xl">Contrasena</CardTitle>
                <CardDescription>
                  Cambia tu contrasena con reautenticacion segura de Firebase Auth.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="current-password">Contrasena actual</Label>
                <Input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password">Nueva contrasena</Label>
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="Minimo 8 caracteres"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirmar nueva contrasena</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button
                className="ml-auto rounded-[3px]"
                disabled={isPasswordSaving || !currentPassword || !newPassword || !confirmPassword}
                onClick={() => void handlePasswordChange()}
              >
                <Save className="mr-2 h-4 w-4" />
                {isPasswordSaving ? 'Actualizando...' : 'Actualizar contrasena'}
              </Button>
            </CardFooter>
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <ShieldCheck className="h-6 w-6 text-primary" />
              <div>
                <CardTitle className="font-headline text-xl">Política de acceso</CardTitle>
                <CardDescription>
                  Parámetros de seguridad aplicados a la empresa activa.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Expirar sesiones inactivas</Label>
                <Select
                  value={String(policy.inactivityHours)}
                  disabled={!canManagePolicy || isSavingSettings}
                  onValueChange={(value) => void savePolicy({ ...policy, inactivityHours: Number(value) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="24">24 horas</SelectItem>
                    <SelectItem value="72">72 horas</SelectItem>
                    <SelectItem value="168">7 días</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Máximo de sesiones activas</Label>
                <Select
                  value={String(policy.maxActiveSessions)}
                  disabled={!canManagePolicy || isSavingSettings}
                  onValueChange={(value) => void savePolicy({ ...policy, maxActiveSessions: Number(value) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 5, 10].map((value) => (
                      <SelectItem key={value} value={String(value)}>
                        {value} dispositivos
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div>
                  <p className="font-medium">Bloquear sesiones simultáneas</p>
                  <p className="text-sm text-muted-foreground">Solo permite una sesión activa por usuario.</p>
                </div>
                <Switch
                  checked={policy.blockSimultaneousSessions}
                  disabled={!canManagePolicy || isSavingSettings}
                  onCheckedChange={(checked) => void savePolicy({ ...policy, blockSimultaneousSessions: checked })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div>
                  <p className="font-medium">Requerir MFA</p>
                  <p className="text-sm text-muted-foreground">Politica preparatoria. No bloquea login en Firebase Spark.</p>
                </div>
                <Switch
                  checked={policy.mfaRequired}
                  disabled={!canManagePolicy || isSavingSettings}
                  onCheckedChange={(checked) => void savePolicy({ ...policy, mfaRequired: checked })}
                />
              </div>
            </CardContent>
            {!canManagePolicy && (
              <CardFooter className="border-t px-6 py-4 text-sm text-muted-foreground">
                Solo owner o admin puede modificar la política de seguridad.
              </CardFooter>
            )}
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <Bell className="h-6 w-6 text-primary" />
              <div>
                <CardTitle className="font-headline text-xl">Alertas de seguridad</CardTitle>
                <CardDescription>
                  Notificaciones para inicios de sesión y revocaciones.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              <div className="flex items-center justify-between rounded-lg border p-4">
                <Label htmlFor="notify-new-login">Nuevo inicio</Label>
                <Switch
                  id="notify-new-login"
                  checked={alerts.notifyNewLogin}
                  disabled={isSavingSettings}
                  onCheckedChange={(checked) => void saveAlerts({ ...alerts, notifyNewLogin: checked })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <Label htmlFor="notify-different-location">Ubicación distinta</Label>
                <Switch
                  id="notify-different-location"
                  checked={alerts.notifyDifferentLocation}
                  disabled={isSavingSettings}
                  onCheckedChange={(checked) => void saveAlerts({ ...alerts, notifyDifferentLocation: checked })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <Label htmlFor="notify-revoked">Sesión revocada</Label>
                <Switch
                  id="notify-revoked"
                  checked={alerts.notifySessionRevoked}
                  disabled={isSavingSettings}
                  onCheckedChange={(checked) => void saveAlerts({ ...alerts, notifySessionRevoked: checked })}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <Laptop className="h-6 w-6 text-primary" />
              <div>
                <CardTitle className="font-headline text-xl">Sesiones activas</CardTitle>
                <CardDescription>
                  Dispositivos registrados por la API segura de sesiones.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {isLoadingSessions ? (
                Array.from({ length: 3 }).map((_, index) => (
                  <Skeleton key={index} className="h-16 w-full" />
                ))
              ) : sessions.length === 0 ? (
                <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No hay sesiones registradas.
                </div>
              ) : (
                <Dialog>
                  <div className="space-y-8">
                    <section className="space-y-3">
                      <div className="border-b pb-3">
                        <h3 className="text-2xl font-semibold tracking-tight">Sesiones web</h3>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Lista de navegadores que han iniciado sesión en tu cuenta. Cancela las sesiones que no reconozcas.
                      </p>
                      {webSessions.length === 0 ? (
                        <div className="rounded-md border border-dashed p-5 text-sm text-muted-foreground">
                          No hay sesiones web registradas.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {webSessions.map((session) => {
                            const Icon = sessionDeviceIcon(session.device?.type);
                            return (
                              <div key={session.id} className="flex items-center gap-5 rounded-md border bg-muted/20 p-5">
                                <Icon className="h-8 w-8 shrink-0 text-muted-foreground" />
                                <div className="min-w-0 flex-grow">
                                  <p className="font-semibold text-slate-700">{sessionLocationTitle(session)}</p>
                                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                                    <span className={session.status === 'active' ? 'h-2.5 w-2.5 rounded-full bg-emerald-600' : 'h-2.5 w-2.5 rounded-full bg-slate-400'} />
                                    <span>{session.status === 'active' ? 'activo' : session.status}</span>
                                  </div>
                                  <p className="mt-1 text-sm text-muted-foreground">{sessionDeviceName(session, currentSessionId)}</p>
                                  <p className="text-sm text-muted-foreground">{sessionCountryLabel(session)}</p>
                                </div>
                                <DialogTrigger asChild>
                                  <Button variant="outline" size="sm" className="rounded-[5px]" onClick={() => setSelectedSession(session)}>
                                    Detalles
                                  </Button>
                                </DialogTrigger>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    <section className="space-y-3">
                      <div className="border-b pb-3">
                        <h3 className="text-2xl font-semibold tracking-tight">Sesiones mobile</h3>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Dispositivos móviles que han iniciado sesión en ContabFlow. Revoca cualquier sesión que no reconozcas.
                      </p>
                      {mobileSessions.length === 0 ? (
                        <div className="rounded-md border border-dashed p-5 text-sm text-muted-foreground">
                          No hay sesiones móviles registradas.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {mobileSessions.map((session) => {
                            const Icon = sessionDeviceIcon(session.device?.type);
                            const isCurrent = session.id === currentSessionId;
                            return (
                              <div key={session.id} className="flex items-start gap-5 rounded-md border p-5">
                                <Icon className="mt-1 h-8 w-8 shrink-0 text-muted-foreground" />
                                <div className="min-w-0 flex-grow space-y-2">
                                  <p className="font-semibold">
                                    {session.device?.os || 'Dispositivo móvil'}{isCurrent ? ' (este dispositivo)' : ''}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    <span className="font-semibold text-foreground">Registrado</span> - {formatDate(session.firstSeenAt)}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    <span className="font-semibold text-foreground">Último acceso</span> - {formatDate(session.lastSeenAt)}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    <span className="font-semibold text-foreground">Ubicación</span> - {formatLocation(session)}
                                  </p>
                                </div>
                                <DialogTrigger asChild>
                                  <Button variant={session.status === 'active' && !isCurrent ? 'destructive' : 'outline'} size="sm" className="rounded-[5px]" onClick={() => setSelectedSession(session)}>
                                    {session.status === 'active' && !isCurrent ? 'Revocar' : 'Detalles'}
                                  </Button>
                                </DialogTrigger>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </div>
                  {selectedSession && (
                    <DialogContent className="max-w-4xl">
                      <DialogHeader>
                        <DialogTitle>Detalles de la sesión</DialogTitle>
                        <DialogDescription>
                          Información registrada por el navegador, la red y la ubicación del dispositivo.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-5 text-sm">
                        <div className="rounded-md border bg-muted/20 p-5">
                          <div className="flex items-start gap-4">
                            <span className={selectedSession.status === 'active' ? 'mt-2 h-2.5 w-2.5 rounded-full bg-emerald-600' : 'mt-2 h-2.5 w-2.5 rounded-full bg-slate-400'} />
                            {(() => {
                              const Icon = sessionDeviceIcon(selectedSession.device?.type);
                              return <Icon className="h-8 w-8 text-muted-foreground" />;
                            })()}
                            <div>
                              <p className="font-semibold text-slate-700">{sessionLocationTitle(selectedSession)}</p>
                              <p className="text-muted-foreground">{sessionDeviceName(selectedSession, currentSessionId)}</p>
                            </div>
                          </div>
                          <p className="mt-4">{sessionCountryLabel(selectedSession)}</p>
                          <div className="mt-4 grid gap-4 md:grid-cols-2">
                            <div>
                              <p className="font-semibold">Dispositivo:</p>
                              <p className="text-muted-foreground">
                                {selectedSession.device?.browser || 'Navegador'} en {selectedSession.device?.os || 'sistema desconocido'}
                              </p>
                            </div>
                            <div>
                              <p className="font-semibold">Dirección IP:</p>
                              <p className="font-mono text-muted-foreground">{selectedSession.network?.ip || 'No disponible'}</p>
                            </div>
                            <div>
                              <p className="font-semibold">Última ubicación:</p>
                              <p className="text-muted-foreground">{formatLocation(selectedSession)}</p>
                              {selectedSession.preciseLocation?.accuracyMeters != null && (
                                <p className="text-xs text-muted-foreground">
                                  Precisión: {Math.round(selectedSession.preciseLocation.accuracyMeters)} m
                                  {selectedSession.preciseLocation.isPreciseWithinFiveMeters ? ' dentro del margen de 5 m' : ''}
                                </p>
                              )}
                            </div>
                            <div>
                              <p className="font-semibold">Sesión iniciada:</p>
                              <p className="text-muted-foreground">{formatDate(selectedSession.firstSeenAt)}</p>
                              <p className="text-muted-foreground">{formatLocation(selectedSession)}</p>
                            </div>
                          </div>
                        </div>
                        {mapEmbedUrl(selectedSession) ? (
                          <iframe
                            title="Mapa de ubicación de sesión"
                            src={mapEmbedUrl(selectedSession) ?? undefined}
                            className="h-72 w-full rounded-md border"
                            loading="lazy"
                          />
                        ) : (
                          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                            No hay coordenadas disponibles para mostrar el mapa.
                          </div>
                        )}
                      </div>
                      <DialogFooter>
                        {selectedSession.id !== currentSessionId && selectedSession.status === 'active' && (
                          <Button
                            variant="destructive"
                            disabled={isSessionActionBusy}
                            onClick={() => void revokeSession(selectedSession.id)}
                          >
                            Cerrar sesión en este dispositivo
                          </Button>
                        )}
                      </DialogFooter>
                    </DialogContent>
                  )}
                </Dialog>
              )}
            </CardContent>
            <CardFooter className="flex flex-col gap-3 border-t px-6 py-4 md:flex-row md:justify-between">
              <p className="text-sm text-muted-foreground">
                {inactiveSessions.length > 0
                  ? `${inactiveSessions.length} sesiones cerradas, expiradas o revocadas permanecen en historial.`
                  : 'No hay sesiones históricas pendientes de revisar.'}
              </p>
              <Button
                variant="destructive"
                className="rounded-[3px]"
                disabled={isSessionActionBusy || activeSessions.length <= 1}
                onClick={() => void revokeOtherSessions()}
              >
                <LogOut className="mr-2 h-4 w-4" />
                Cerrar sesión en todos los demás dispositivos
              </Button>
            </CardFooter>
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <Clock className="h-6 w-6 text-primary" />
              <div>
                <CardTitle className="font-headline text-xl">Historial de seguridad</CardTitle>
                <CardDescription>
                  Eventos recientes de sesiones y políticas.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {events.length === 0 ? (
                <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No hay eventos de seguridad registrados.
                </div>
              ) : (
                events.slice(0, 10).map((event) => (
                  <div key={event.id} className="flex gap-3 rounded-md border p-3">
                    <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-600" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">{event.action || 'Evento'}</p>
                        <span className="text-xs text-muted-foreground">{formatDate(event.createdAt)}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{event.description || 'Sin descripción'}</p>
                      {event.sessionId && (
                        <p className="mt-1 font-mono text-xs text-muted-foreground">Sesión: {event.sessionId}</p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button variant="outline" className="ml-auto rounded-[3px]" onClick={exportSecurityHistory} disabled={events.length === 0}>
                <Download className="mr-2 h-4 w-4" />
                Exportar CSV
              </Button>
            </CardFooter>
          </Card>

          {policy.mfaRequired && (
            <div className="flex gap-3 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
              <MapPin className="h-5 w-5 shrink-0" />
              <p>
                MFA está marcado como obligatorio para esta empresa. El siguiente paso técnico es integrar el
                proveedor MFA real de Firebase/Auth antes de bloquear inicios de sesión.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

