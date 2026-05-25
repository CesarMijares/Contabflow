import admin from 'firebase-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { isAdminPanelEmail } from '@/lib/admin-access';
import { getSupportModuleLabel, minutesBetween } from '@/lib/support';
import type { NextRequest } from 'next/server';

export async function requireSupportAdmin(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    const error = new Error('No autorizado.');
    (error as Error & { status?: number }).status = 401;
    throw error;
  }

  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const user = await adminAuth.getUser(decoded.uid);
  const userSnap = await adminDb.collection('users').doc(decoded.uid).get();
  const profile = (userSnap.data() || {}) as Record<string, any>;

  if (
    profile.adminPanelAccess === true ||
    profile.isAdmin === true ||
    profile.isSuperAdmin === true ||
    isAdminPanelEmail(user.email)
  ) {
    return {
      uid: decoded.uid,
      email: user.email || '',
      displayName: user.displayName || String(profile.name || profile.displayName || ''),
      profile,
      scopeCompanyId: null as string | null,
      isGlobalSupportAdmin: true,
    };
  }

  const activeCompanyId = String(profile.activeCompanyId || '').trim();
  if (activeCompanyId) {
    const membershipSnap = await adminDb
      .collection('companies')
      .doc(activeCompanyId)
      .collection('users')
      .doc(decoded.uid)
      .get();

    const membershipRole = String(membershipSnap.data()?.role || '').toLowerCase();
    if (membershipSnap.exists && membershipRole === 'owner') {
      return {
        uid: decoded.uid,
        email: user.email || '',
        displayName: user.displayName || String(profile.name || profile.displayName || ''),
        profile,
        scopeCompanyId: activeCompanyId,
        isGlobalSupportAdmin: false,
      };
    }
  }

  const error = new Error('No tienes acceso al panel de soporte.');
  (error as Error & { status?: number }).status = 403;
  throw error;
}

export function serializeSupportTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

export function serializeSupportTicket(doc: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = doc.data();
  const createdAt = serializeSupportTimestamp(data.createdAt);
  const responseStartedAt = serializeSupportTimestamp(data.responseStartedAt);
  const resolvedAt = serializeSupportTimestamp(data.resolvedAt);
  const createdDate = createdAt ? new Date(createdAt) : null;

  return {
    id: doc.id,
    ...data,
    moduleLabel: data.moduleLabel || getSupportModuleLabel(data.moduleKey),
    createdAt,
    updatedAt: serializeSupportTimestamp(data.updatedAt),
    responseStartedAt,
    resolvedAt,
    slaResponseDueAt: serializeSupportTimestamp(data.slaResponseDueAt),
    slaResolutionDueAt: serializeSupportTimestamp(data.slaResolutionDueAt),
    elapsedMinutes: createdDate && !resolvedAt ? minutesBetween(createdDate) : data.elapsedMinutes || 0,
  };
}

export function serializeSupportEvent(doc: FirebaseFirestore.QueryDocumentSnapshot) {
  const data = doc.data();
  return {
    id: doc.id,
    ...data,
    createdAt: serializeSupportTimestamp(data.createdAt),
  };
}

export async function createSupportEvent(data: Record<string, unknown>) {
  await adminDb.collection('support_ticket_events').add({
    ...data,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}
