'use client';

import Link from 'next/link';
import { ChangeEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building,
  CalendarDays,
  Clock,
  CreditCard,
  DatabaseBackup,
  Download,
  MapPin,
  Monitor,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Upload,
  User,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { formatPlanName } from '@/lib/access-control';
import { formatPlanDate, getRemainingPlanDays, isPlanExpired } from '@/lib/billing';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

type Company = {
  id: string;
  name?: string;
  ruc?: string;
  currency?: string;
  plan?: string;
  planActivatedAt?: unknown;
  planExpiresAt?: unknown;
  subscriptionStatus?: string;
};

type BackupPreview = {
  company: {
    id: string;
    name?: string;
  };
  generatedAt: string;
  totalDocs: number;
  summary: Record<string, number>;
  impact?: BackupImpact;
};

type BackupImpact = {
  totalDocs: number;
  createCount: number;
  updateCount: number;
  conflictCount: number;
  blocked: boolean;
  blockReason?: string | null;
  lastRestoredBackupAt?: string | null;
  collections: Record<string, {
    incoming: number;
    create: number;
    update: number;
    conflicts: string[];
  }>;
};

type BackupHistoryRecord = {
  id: string;
  action: string;
  description: string;
  actorName: string;
  actorEmail?: string;
  createdAt?: string | null;
  backupGeneratedAt?: string | null;
  totalDocs: number;
  summary: Record<string, number>;
};

type SecuritySession = {
  id: string;
  status: string;
  device?: {
    type?: string;
    os?: string;
    browser?: string;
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

const BACKUP_CONFIRMATION = 'RESTORE';
const SESSION_ID_KEY = 'contabflow:session-id';
const DEFAULT_SECURITY_ALERTS: SecurityAlerts = {
  notifyNewLogin: true,
  notifyDifferentLocation: true,
  notifySessionRevoked: true,
};
const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  inactivityHours: 72,
  maxActiveSessions: 5,
  blockSimultaneousSessions: false,
  mfaRequired: false,
};

function buildBackupFileName(company: Company | null) {
  const safeName = (company?.name || company?.id || 'empresa')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `contabflow-backup-${safeName}-${stamp}.json`;
}

function getCurrentSessionId() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(SESSION_ID_KEY) || '';
}

function formatLocation(session: SecuritySession) {
  if (session.displayLocation) return session.displayLocation;
  if (session.preciseLocation?.label) return session.preciseLocation.label;

  if (session.preciseLocation?.latitude && session.preciseLocation?.longitude) {
    const accuracy = Number(session.preciseLocation.accuracyMeters ?? 0);
    return `GPS navegador (${accuracy > 0 ? `${Math.round(accuracy)} m` : 'sin precision'})`;
  }

  const city = [session.network?.city, session.network?.region, session.network?.country].filter(Boolean).join(', ');
  return city || 'Ubicacion no disponible';
}

function sessionDeviceIcon(type?: string) {
  return type === 'mobile' || type === 'tablet' ? Smartphone : Monitor;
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

export default function SettingsPage() {
  const { user, userProfile } = useAuth();
  const [company, setCompany] = useState<Company | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [backupPayload, setBackupPayload] = useState<unknown>(null);
  const [backupFileName, setBackupFileName] = useState('');
  const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');
  const [isBackupBusy, setIsBackupBusy] = useState(false);
  const [restoreConfirmation, setRestoreConfirmation] = useState('');
  const [backupHistory, setBackupHistory] = useState<BackupHistoryRecord[]>([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [sessions, setSessions] = useState<SecuritySession[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [isSessionsLoading, setIsSessionsLoading] = useState(false);
  const [sessionMessage, setSessionMessage] = useState('');
  const [securityAlerts, setSecurityAlerts] = useState<SecurityAlerts>(DEFAULT_SECURITY_ALERTS);
  const [securityPolicy, setSecurityPolicy] = useState<SecurityPolicy>(DEFAULT_SECURITY_POLICY);
  const [canManageSecurityPolicy, setCanManageSecurityPolicy] = useState(false);
  const [isSecuritySettingsSaving, setIsSecuritySettingsSaving] = useState(false);

  const loadCompany = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId) {
      setCompany(null);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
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
    } finally {
      setIsLoading(false);
    }
  }, [user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadCompany();
  }, [loadCompany]);

  const remainingDays = getRemainingPlanDays(company?.planExpiresAt);
  const expired = isPlanExpired(company?.planExpiresAt);
  const activeCompanyId = userProfile?.activeCompanyId || company?.id || '';
  const canManageBackups = useMemo(
    () => ['owner', 'admin'].includes(String(userProfile?.role || '').toLowerCase()),
    [userProfile?.role]
  );

  const getToken = useCallback(async () => {
    if (!user) throw new Error('Sesion no disponible.');
    return user.getIdToken();
  }, [user]);

  const loadBackupHistory = useCallback(async () => {
    if (!activeCompanyId || !canManageBackups) {
      setBackupHistory([]);
      return;
    }

    try {
      setIsHistoryLoading(true);
      const token = await getToken();
      const response = await fetch(
        `/api/company/backups/history?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar historial de backups.');
      }
      setBackupHistory((result.records ?? []) as BackupHistoryRecord[]);
    } catch {
      setBackupHistory([]);
    } finally {
      setIsHistoryLoading(false);
    }
  }, [activeCompanyId, canManageBackups, getToken]);

  useEffect(() => {
    void loadBackupHistory();
  }, [loadBackupHistory]);

  const loadSessions = useCallback(async () => {
    if (!user) {
      setSessions([]);
      return;
    }

    try {
      setIsSessionsLoading(true);
      const token = await getToken();
      const response = await fetch('/api/security/sessions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar sesiones activas.');
      }
      setSessions((result.sessions ?? []) as SecuritySession[]);
      setSecurityEvents((result.events ?? []) as SecurityEvent[]);
    } catch {
      setSessions([]);
      setSecurityEvents([]);
    } finally {
      setIsSessionsLoading(false);
    }
  }, [getToken, user]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const loadSecuritySettings = useCallback(async () => {
    if (!user) return;

    try {
      const token = await getToken();
      const response = await fetch(`/api/security/settings?companyId=${encodeURIComponent(activeCompanyId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar configuracion de seguridad.');
      }
      setSecurityAlerts((result.alerts ?? DEFAULT_SECURITY_ALERTS) as SecurityAlerts);
      setSecurityPolicy((result.policy ?? DEFAULT_SECURITY_POLICY) as SecurityPolicy);
      setCanManageSecurityPolicy(Boolean(result.canManagePolicy));
    } catch {
      setSecurityAlerts(DEFAULT_SECURITY_ALERTS);
      setSecurityPolicy(DEFAULT_SECURITY_POLICY);
      setCanManageSecurityPolicy(false);
    }
  }, [activeCompanyId, getToken, user]);

  useEffect(() => {
    void loadSecuritySettings();
  }, [loadSecuritySettings]);

  const saveSecurityAlerts = useCallback(async (nextAlerts: SecurityAlerts) => {
    if (!user) return;

    setSecurityAlerts(nextAlerts);
    try {
      setIsSecuritySettingsSaving(true);
      const token = await getToken();
      const response = await fetch('/api/security/settings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'alerts',
          alerts: nextAlerts,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudieron guardar alertas.');
      setSecurityAlerts((result.alerts ?? nextAlerts) as SecurityAlerts);
    } finally {
      setIsSecuritySettingsSaving(false);
    }
  }, [getToken, user]);

  const saveSecurityPolicy = useCallback(async (nextPolicy: SecurityPolicy) => {
    if (!user || !activeCompanyId || !canManageSecurityPolicy) return;

    setSecurityPolicy(nextPolicy);
    try {
      setIsSecuritySettingsSaving(true);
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
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar politica.');
      setSecurityPolicy((result.policy ?? nextPolicy) as SecurityPolicy);
      void loadSessions();
    } finally {
      setIsSecuritySettingsSaving(false);
    }
  }, [activeCompanyId, canManageSecurityPolicy, getToken, loadSessions, user]);

  const handleRevokeSession = useCallback(async (targetSessionId: string) => {
    if (!user) return;

    try {
      setSessionMessage('');
      const token = await getToken();
      const response = await fetch('/api/security/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'revoke',
          sessionId: getCurrentSessionId(),
          targetSessionId,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo revocar la sesion.');
      }
      setSessionMessage('Sesion revocada. Ese dispositivo saldra al enviar el siguiente heartbeat.');
      void loadSessions();
    } catch (error: any) {
      setSessionMessage(error.message || 'No se pudo revocar la sesion.');
    }
  }, [getToken, loadSessions, user]);

  const handleRevokeOtherSessions = useCallback(async () => {
    if (!user) return;

    try {
      setSessionMessage('');
      const token = await getToken();
      const response = await fetch('/api/security/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'revoke-others',
          sessionId: getCurrentSessionId(),
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cerrar las demas sesiones.');
      }
      setSessionMessage('Todas las demas sesiones fueron revocadas.');
      void loadSessions();
    } catch (error: any) {
      setSessionMessage(error.message || 'No se pudieron cerrar las demas sesiones.');
    }
  }, [getToken, loadSessions, user]);

  const handleExportSecurityHistory = useCallback(() => {
    const rows = [
      ['Fecha', 'Evento', 'Descripcion', 'Sesion'],
      ...securityEvents.map((event) => [
        formatPlanDate(event.createdAt),
        event.action,
        event.description,
        event.sessionId || '',
      ]),
    ];
    downloadCsv(`contabflow-historial-seguridad-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }, [securityEvents]);

  const handleGenerateBackup = useCallback(async () => {
    if (!activeCompanyId) return;

    try {
      setIsBackupBusy(true);
      setBackupError('');
      setBackupMessage('');
      const token = await getToken();
      const response = await fetch(`/api/company/backups?companyId=${encodeURIComponent(activeCompanyId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo generar el backup.');
      }

      const blob = new Blob([JSON.stringify(result.backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = buildBackupFileName(company);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setBackupMessage('Backup generado y descargado correctamente.');
      void loadBackupHistory();
    } catch (error: any) {
      setBackupError(error.message || 'No se pudo generar el backup.');
    } finally {
      setIsBackupBusy(false);
    }
  }, [activeCompanyId, company, getToken, loadBackupHistory]);

  const handleBackupFile = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setBackupPayload(null);
    setBackupPreview(null);
    setBackupMessage('');
    setBackupError('');
    setRestoreConfirmation('');

    if (!file) return;

    try {
      const text = await file.text();
      setBackupPayload(JSON.parse(text));
      setBackupFileName(file.name);
      setBackupMessage('Archivo cargado. Valida el contenido antes de restaurar.');
    } catch {
      setBackupError('El archivo no es un JSON valido.');
    }
  }, []);

  const handlePreviewBackup = useCallback(async () => {
    if (!activeCompanyId || !backupPayload) return;

    try {
      setIsBackupBusy(true);
      setBackupError('');
      setBackupMessage('');
      const token = await getToken();
      const response = await fetch('/api/company/backups', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          mode: 'preview',
          backup: backupPayload,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo validar el backup.');
      }

      setBackupPreview(result.preview as BackupPreview);
      setBackupMessage('Backup validado. Revisa el resumen antes de restaurar.');
      void loadBackupHistory();
    } catch (error: any) {
      setBackupError(error.message || 'No se pudo validar el backup.');
    } finally {
      setIsBackupBusy(false);
    }
  }, [activeCompanyId, backupPayload, getToken, loadBackupHistory]);

  const handleRestoreBackup = useCallback(async () => {
    if (!activeCompanyId || !backupPayload || !backupPreview) return;

    try {
      setIsBackupBusy(true);
      setBackupError('');
      setBackupMessage('');
      const token = await getToken();
      const response = await fetch('/api/company/backups', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          mode: 'restore',
          confirmation: restoreConfirmation,
          backup: backupPayload,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo restaurar el backup.');
      }

      setBackupMessage(`Restore aplicado correctamente. Documentos procesados: ${result.restoredDocs ?? 0}.`);
      setRestoreConfirmation('');
      void loadBackupHistory();
    } catch (error: any) {
      setBackupError(error.message || 'No se pudo restaurar el backup.');
    } finally {
      setIsBackupBusy(false);
    }
  }, [activeCompanyId, backupPayload, backupPreview, getToken, loadBackupHistory, restoreConfirmation]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Configuración</h1>
            <p className="text-sm text-muted-foreground">
              Gestiona la información principal de tu empresa, perfil, plan y respaldo de datos.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-3xl space-y-8">
          <Card>
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <Building className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">Información de la empresa</CardTitle>
                <CardDescription>Datos base usados por los módulos operativos.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="text-sm text-muted-foreground">Nombre</p>
                <div className="font-medium text-foreground">
                  {isLoading ? <Skeleton className="h-5 w-36" /> : company?.name || 'No definido'}
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">RUC</p>
                <div className="font-medium text-foreground">
                  {isLoading ? <Skeleton className="h-5 w-28" /> : company?.ruc || 'No definido'}
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Moneda</p>
                <div className="font-medium text-foreground">
                  {isLoading ? <Skeleton className="h-5 w-20" /> : company?.currency || 'USD'}
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Empresa activa</p>
                <p className="font-medium text-foreground">{activeCompanyId || 'No definida'}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <User className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">Perfil de usuario</CardTitle>
                <CardDescription>Resumen del acceso con el que estás operando.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="text-sm text-muted-foreground">Nombre</p>
                <p className="font-medium text-foreground">{userProfile?.name || 'No definido'}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Correo</p>
                <p className="font-medium text-foreground">{userProfile?.email || 'No definido'}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Rol</p>
                <p className="font-medium capitalize text-foreground">{userProfile?.role || 'No definido'}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Estado</p>
                <p className="font-medium capitalize text-foreground">{userProfile?.status || 'No definido'}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <ShieldCheck className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">Sesiones activas</CardTitle>
                <CardDescription>Dispositivos conectados, red usada y precision de ubicacion disponible.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                La ubicacion visible usa Ambato, Tungurahua como etiqueta operativa. Las coordenadas y el margen de precision siguen dependiendo del permiso de geolocalizacion del navegador.
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-lg border bg-background p-4">
                  <p className="mb-3 font-medium">Alertas de seguridad</p>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="notify-new-login">Nuevo inicio de sesion</Label>
                      <Switch
                        id="notify-new-login"
                        checked={securityAlerts.notifyNewLogin}
                        disabled={isSecuritySettingsSaving}
                        onCheckedChange={(checked) =>
                          void saveSecurityAlerts({ ...securityAlerts, notifyNewLogin: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="notify-location">Ubicacion distinta</Label>
                      <Switch
                        id="notify-location"
                        checked={securityAlerts.notifyDifferentLocation}
                        disabled={isSecuritySettingsSaving}
                        onCheckedChange={(checked) =>
                          void saveSecurityAlerts({ ...securityAlerts, notifyDifferentLocation: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="notify-revoke">Revocacion de sesion</Label>
                      <Switch
                        id="notify-revoke"
                        checked={securityAlerts.notifySessionRevoked}
                        disabled={isSecuritySettingsSaving}
                        onCheckedChange={(checked) =>
                          void saveSecurityAlerts({ ...securityAlerts, notifySessionRevoked: checked })
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border bg-background p-4">
                  <p className="mb-3 font-medium">Politica por empresa</p>
                  <div className="space-y-3">
                    <div>
                      <Label>Inactividad maxima</Label>
                      <Select
                        value={String(securityPolicy.inactivityHours)}
                        disabled={!canManageSecurityPolicy || isSecuritySettingsSaving}
                        onValueChange={(value) =>
                          void saveSecurityPolicy({ ...securityPolicy, inactivityHours: Number(value) })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccionar tiempo" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="24">24 horas</SelectItem>
                          <SelectItem value="72">72 horas</SelectItem>
                          <SelectItem value="168">7 dias</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Maximo de dispositivos activos</Label>
                      <Select
                        value={String(securityPolicy.maxActiveSessions)}
                        disabled={!canManageSecurityPolicy || isSecuritySettingsSaving}
                        onValueChange={(value) =>
                          void saveSecurityPolicy({ ...securityPolicy, maxActiveSessions: Number(value) })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccionar limite" />
                        </SelectTrigger>
                        <SelectContent>
                          {[1, 2, 3, 5, 10].map((count) => (
                            <SelectItem key={count} value={String(count)}>
                              {count} dispositivos
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="block-simultaneous">Bloquear sesiones simultaneas</Label>
                      <Switch
                        id="block-simultaneous"
                        checked={securityPolicy.blockSimultaneousSessions}
                        disabled={!canManageSecurityPolicy || isSecuritySettingsSaving}
                        onCheckedChange={(checked) =>
                          void saveSecurityPolicy({ ...securityPolicy, blockSimultaneousSessions: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <Label htmlFor="mfa-required">Requerir MFA</Label>
                        <p className="text-xs text-muted-foreground">Base de politica lista; requiere habilitar MFA en Firebase Auth.</p>
                      </div>
                      <Switch
                        id="mfa-required"
                        checked={securityPolicy.mfaRequired}
                        disabled={!canManageSecurityPolicy || isSecuritySettingsSaving}
                        onCheckedChange={(checked) =>
                          void saveSecurityPolicy({ ...securityPolicy, mfaRequired: checked })
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => void loadSessions()} disabled={isSessionsLoading}>
                    <RefreshCw className={`mr-2 h-4 w-4 ${isSessionsLoading ? 'animate-spin' : ''}`} />
                    Actualizar sesiones
                  </Button>
                  <Button type="button" variant="destructive" size="sm" onClick={() => void handleRevokeOtherSessions()}>
                    Cerrar sesion en todos los demas dispositivos
                  </Button>
                </div>
              </div>

              {isSessionsLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-20 w-full" />
                  <Skeleton className="h-20 w-full" />
                </div>
              ) : sessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay sesiones registradas todavia.</p>
              ) : (
                <div className="space-y-3">
                  {sessions.map((session) => {
                    const DeviceIcon = sessionDeviceIcon(session.device?.type);
                    const isCurrent = session.id === getCurrentSessionId();
                    const isRevoked = ['revoked', 'expired'].includes(session.status);
                    const isPrecise = session.preciseLocation?.isPreciseWithinFiveMeters === true;

                    return (
                      <div key={session.id} className="rounded-lg border bg-background p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex gap-3">
                            <DeviceIcon className="mt-1 h-5 w-5 text-blue-700" />
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-medium">
                                  {session.device?.browser || 'Navegador'} en {session.device?.os || 'SO desconocido'}
                                </p>
                                {isCurrent ? <Badge>Actual</Badge> : null}
                                <Badge variant={isRevoked ? 'destructive' : 'outline'}>{session.status || 'active'}</Badge>
                              </div>
                              <p className="text-sm text-muted-foreground">IP: {session.network?.ip || 'No disponible'}</p>
                              <div className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
                                <MapPin className="mt-0.5 h-4 w-4" />
                                <div>
                                  <p>{formatLocation(session)}</p>
                                  {session.preciseLocation?.latitude && session.preciseLocation?.longitude ? (
                                    <p>
                                      {session.preciseLocation.latitude.toFixed(6)}, {session.preciseLocation.longitude.toFixed(6)}
                                      {isPrecise ? ' - precision <= 5 m' : ''}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="text-right text-sm">
                            <p className="font-medium">Ultima actividad</p>
                            <p className="text-muted-foreground">{formatPlanDate(session.lastSeenAt)}</p>
                            {!isCurrent && !isRevoked ? (
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                className="mt-3"
                                onClick={() => void handleRevokeSession(session.id)}
                              >
                                Revocar
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {sessionMessage ? (
                <div className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">{sessionMessage}</div>
              ) : null}

              <div className="rounded-lg border bg-muted/30 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Historial de seguridad</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleExportSecurityHistory}
                    disabled={securityEvents.length === 0}
                  >
                    Exportar CSV
                  </Button>
                </div>
                {securityEvents.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aun no hay eventos de seguridad registrados.</p>
                ) : (
                  <div className="space-y-2">
                    {securityEvents.slice(0, 8).map((event) => (
                      <div key={event.id} className="flex flex-wrap items-start justify-between gap-3 rounded-md bg-background p-3 text-sm">
                        <div>
                          <Badge variant="outline">{event.action || 'EVENTO'}</Badge>
                          <p className="mt-1 text-muted-foreground">{event.description || 'Evento de seguridad.'}</p>
                        </div>
                        <p className="text-muted-foreground">{formatPlanDate(event.createdAt)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <CreditCard className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">Gestión del plan</CardTitle>
                <CardDescription>Vigencia real desde activación y estado actual de la suscripción.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-background p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="font-medium">Plan actual</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20">
                        {formatPlanName(((company?.plan as 'trial' | 'basic' | 'pro' | 'enterprise' | undefined) ?? 'trial'))}
                      </Badge>
                      <Badge variant="outline" className={expired ? 'border-red-500 text-red-600' : ''}>
                        {(company?.subscriptionStatus || userProfile?.subscriptionStatus || 'trialing').toString()}
                      </Badge>
                    </div>
                  </div>
                  {expired ? (
                    <div className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                      <AlertTriangle className="h-4 w-4" />
                      Plan vencido
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 grid gap-4 md:grid-cols-3">
                  <div>
                    <p className="text-sm text-muted-foreground">Activado</p>
                    <div className="font-medium text-foreground">
                      {isLoading ? <Skeleton className="h-5 w-28" /> : formatPlanDate(company?.planActivatedAt)}
                    </div>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Vence</p>
                    <div className="font-medium text-foreground">
                      {isLoading ? <Skeleton className="h-5 w-28" /> : formatPlanDate(company?.planExpiresAt)}
                    </div>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Días restantes</p>
                    <p className={`font-medium ${expired ? 'text-red-600' : 'text-foreground'}`}>
                      {remainingDays === null ? 'No definido' : remainingDays}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">
                <div className="mb-2 flex items-center gap-2 font-medium text-foreground">
                  <CalendarDays className="h-4 w-4" />
                  Vigencia operativa
                </div>
                <p>
                  La fecha de vencimiento se calcula desde la activación real del plan, ya sea por Stripe o por aprobación administrativa de un depósito o transferencia.
                </p>
              </div>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button asChild className="ml-auto">
                <Link href="/pricing">
                  <Save className="mr-2 h-4 w-4" />
                  Ver planes
                </Link>
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <DatabaseBackup className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">Backups y restore controlado</CardTitle>
                <CardDescription>Exporta y restaura datos de la empresa desde API segura con auditoría.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {!canManageBackups ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                  Solo usuarios owner o admin pueden generar o restaurar backups.
                </div>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border bg-background p-4">
                  <div className="mb-3 flex items-center gap-2 font-medium">
                    <Download className="h-4 w-4" />
                    Exportar backup
                  </div>
                  <p className="mb-4 text-sm text-muted-foreground">
                    Descarga un archivo JSON con las colecciones operativas permitidas de la empresa activa.
                  </p>
                  <Button onClick={handleGenerateBackup} disabled={!canManageBackups || !activeCompanyId || isBackupBusy}>
                    Generar backup
                  </Button>
                </div>

                <div className="rounded-lg border bg-background p-4">
                  <div className="mb-3 flex items-center gap-2 font-medium">
                    <Upload className="h-4 w-4" />
                    Preparar restore
                  </div>
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="backup-file">Archivo JSON</Label>
                      <Input
                        id="backup-file"
                        type="file"
                        accept="application/json,.json"
                        disabled={!canManageBackups || isBackupBusy}
                        onChange={handleBackupFile}
                      />
                    </div>
                    {backupFileName ? <p className="text-xs text-muted-foreground">Archivo: {backupFileName}</p> : null}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handlePreviewBackup}
                      disabled={!canManageBackups || !backupPayload || isBackupBusy}
                    >
                      Validar archivo
                    </Button>
                  </div>
                </div>
              </div>

              {backupPreview ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
                  <div className="mb-3 flex items-center gap-2 font-semibold">
                    <ShieldCheck className="h-4 w-4" />
                    Backup validado
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div>
                      <p className="text-blue-700">Empresa</p>
                      <p className="font-medium">{backupPreview.company.name || backupPreview.company.id}</p>
                    </div>
                    <div>
                      <p className="text-blue-700">Generado</p>
                      <p className="font-medium">{formatPlanDate(backupPreview.generatedAt)}</p>
                    </div>
                    <div>
                      <p className="text-blue-700">Documentos</p>
                      <p className="font-medium">{backupPreview.totalDocs}</p>
                    </div>
                  </div>
                  {backupPreview.impact ? (
                    <div className="mt-4 rounded-md bg-white/80 p-3">
                      <div className="grid gap-3 md:grid-cols-4">
                        <div>
                          <p className="text-blue-700">Crear</p>
                          <p className="font-semibold">{backupPreview.impact.createCount}</p>
                        </div>
                        <div>
                          <p className="text-blue-700">Actualizar</p>
                          <p className="font-semibold">{backupPreview.impact.updateCount}</p>
                        </div>
                        <div>
                          <p className="text-blue-700">Conflictos</p>
                          <p className="font-semibold">{backupPreview.impact.conflictCount}</p>
                        </div>
                        <div>
                          <p className="text-blue-700">Estado</p>
                          <p className={backupPreview.impact.blocked ? 'font-semibold text-red-700' : 'font-semibold text-emerald-700'}>
                            {backupPreview.impact.blocked ? 'Bloqueado' : 'Listo'}
                          </p>
                        </div>
                      </div>
                      {backupPreview.impact.lastRestoredBackupAt ? (
                        <p className="mt-2 text-xs text-blue-800">
                          Ultimo restore aplicado: {formatPlanDate(backupPreview.impact.lastRestoredBackupAt)}
                        </p>
                      ) : null}
                      {backupPreview.impact.blockReason ? (
                        <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700">
                          {backupPreview.impact.blockReason}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="mt-4 grid gap-2 md:grid-cols-3">
                    {Object.entries(backupPreview.impact?.collections ?? backupPreview.summary)
                      .filter(([, value]) => (typeof value === 'number' ? value : value.incoming) > 0)
                      .map(([collectionName, value]) => (
                        <div key={collectionName} className="rounded-md bg-white/70 px-3 py-2">
                          <p className="font-medium">{collectionName}</p>
                          {typeof value === 'number' ? (
                            <p className="text-blue-700">{value} docs</p>
                          ) : (
                            <p className="text-blue-700">
                              {value.incoming} docs, {value.create} nuevos, {value.update} actualizan
                            </p>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              ) : null}

              <div className="rounded-lg border border-red-200 bg-red-50 p-4">
                <div className="mb-3 flex items-center gap-2 font-medium text-red-800">
                  <AlertTriangle className="h-4 w-4" />
                  Restauración
                </div>
                <p className="mb-3 text-sm text-red-700">
                  El restore solo actualiza o crea documentos permitidos por ID. No borra datos existentes. Para aplicar el restore escribe RESTORE.
                </p>
                <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                  <Input
                    value={restoreConfirmation}
                    onChange={(event) => setRestoreConfirmation(event.target.value)}
                    placeholder="Escribe RESTORE"
                    disabled={!backupPreview || isBackupBusy}
                  />
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={
                      !canManageBackups ||
                      !backupPreview ||
                      backupPreview.impact?.blocked ||
                      restoreConfirmation !== BACKUP_CONFIRMATION ||
                      isBackupBusy
                    }
                    onClick={handleRestoreBackup}
                  >
                    Restaurar backup
                  </Button>
                </div>
              </div>

              <div className="rounded-lg border bg-background p-4">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      <Clock className="h-4 w-4" />
                      Historial de backups y restores
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Ultimas acciones registradas en auditoria interna.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadBackupHistory()}
                    disabled={!canManageBackups || isHistoryLoading}
                  >
                    <RefreshCw className={`mr-2 h-4 w-4 ${isHistoryLoading ? 'animate-spin' : ''}`} />
                    Actualizar
                  </Button>
                </div>

                {!canManageBackups ? (
                  <p className="text-sm text-muted-foreground">No tienes permisos para consultar este historial.</p>
                ) : isHistoryLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                ) : backupHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aun no hay backups o restores registrados.</p>
                ) : (
                  <div className="space-y-3">
                    {backupHistory.map((record) => (
                      <div key={record.id} className="rounded-md border bg-muted/30 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="outline">{record.action || 'BACKUP'}</Badge>
                              <p className="font-medium">{record.actorName}</p>
                            </div>
                            {record.actorEmail ? (
                              <p className="text-xs text-muted-foreground">{record.actorEmail}</p>
                            ) : null}
                          </div>
                          <div className="text-right text-sm">
                            <p className="font-medium">{formatPlanDate(record.createdAt)}</p>
                            <p className="text-muted-foreground">{record.totalDocs} documentos</p>
                          </div>
                        </div>
                        <p className="mt-2 text-sm text-muted-foreground">{record.description || 'Accion de backup.'}</p>
                        {record.backupGeneratedAt ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Backup original: {formatPlanDate(record.backupGeneratedAt)}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {backupMessage ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                  {backupMessage}
                </div>
              ) : null}
              {backupError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  {backupError}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
