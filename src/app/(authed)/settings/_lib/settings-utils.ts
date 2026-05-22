export type Company = {
  id: string;
  name?: string;
  ruc?: string;
  currency?: string;
  plan?: string;
  planActivatedAt?: unknown;
  planExpiresAt?: unknown;
  subscriptionStatus?: string;
};

export type BackupPreview = {
  company: {
    id: string;
    name?: string;
  };
  generatedAt: string;
  totalDocs: number;
  summary: Record<string, number>;
  impact?: BackupImpact;
};

export type BackupImpact = {
  totalDocs: number;
  createCount: number;
  updateCount: number;
  conflictCount: number;
  blocked: boolean;
  blockReason?: string | null;
  requiresHighConflictConfirmation?: boolean;
  highConflictConfirmationPhrase?: string | null;
  lastRestoredBackupAt?: string | null;
  collections: Record<string, {
    incoming: number;
    create: number;
    update: number;
    conflicts: string[];
  }>;
};

export type BackupHistoryRecord = {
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

export type SecuritySession = {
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

export type SecurityEvent = {
  id: string;
  action: string;
  description: string;
  sessionId?: string;
  createdAt?: string | null;
};

export type SecurityAlerts = {
  notifyNewLogin: boolean;
  notifyDifferentLocation: boolean;
  notifySessionRevoked: boolean;
};

export type SecurityPolicy = {
  inactivityHours: number;
  maxActiveSessions: number;
  blockSimultaneousSessions: boolean;
  mfaRequired: boolean;
};

export const BACKUP_CONFIRMATION = 'RESTORE';
export const SESSION_ID_KEY = 'contabflow:session-id';
export const DEFAULT_SECURITY_ALERTS: SecurityAlerts = {
  notifyNewLogin: true,
  notifyDifferentLocation: true,
  notifySessionRevoked: true,
};
export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  inactivityHours: 72,
  maxActiveSessions: 5,
  blockSimultaneousSessions: false,
  mfaRequired: false,
};

export function buildBackupFileName(company: Company | null) {
  const safeName = (company?.name || company?.id || 'empresa')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `contabflow-backup-${safeName}-${stamp}.json`;
}

export function getCurrentSessionId() {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(SESSION_ID_KEY) || '';
}

export function formatLocation(session: SecuritySession) {
  if (session.displayLocation) return session.displayLocation;
  if (session.preciseLocation?.label) return session.preciseLocation.label;

  if (session.preciseLocation?.latitude && session.preciseLocation?.longitude) {
    const accuracy = Number(session.preciseLocation.accuracyMeters ?? 0);
    return `GPS navegador (${accuracy > 0 ? `${Math.round(accuracy)} m` : 'sin precision'})`;
  }

  const city = [session.network?.city, session.network?.region, session.network?.country].filter(Boolean).join(', ');
  return city || 'Ubicacion no disponible';
}

export function sessionDeviceIcon(type?: string) {
  return type === 'mobile' || type === 'tablet' ? Smartphone : Monitor;
}

export function csvCell(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export function downloadCsv(fileName: string, rows: unknown[][]) {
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
import { Monitor, Smartphone } from 'lucide-react';


