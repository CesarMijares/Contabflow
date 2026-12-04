import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { buildOperationalNotifications, type StoredNotificationState } from '@/lib/notifications-admin';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar notificaciones.'
    );

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, snapshot] = await Promise.all([
      companyRef.get(),
      companyRef.collection('notifications').orderBy('createdAt', 'desc').get(),
    ]);

    if (!companySnap.exists) {
      return NextResponse.json({ error: 'Empresa no encontrada.' }, { status: 404 });
    }

    const storedNotifications = snapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        title: clean(data.title),
        description: clean(data.description),
        href: clean(data.href) || null,
        severity: clean(data.severity) || 'info',
        isActive: data.isActive !== false,
        readBy: Array.isArray(data.readBy) ? data.readBy.map(clean).filter(Boolean) : [],
        createdAt: serializeTimestamp(data.createdAt),
      };
    });
    const storedById = new Map<string, StoredNotificationState>(
      storedNotifications.map((notification) => [
        notification.id,
        { isActive: notification.isActive, readBy: notification.readBy },
      ])
    );
    const operationalNotifications = await buildOperationalNotifications({
      companyRef,
      company: companySnap.data() ?? {},
      storedById,
    });

    const storedSystemIds = new Set(operationalNotifications.map((notification) => notification.id));

    return NextResponse.json({
      notifications: [
        ...operationalNotifications,
        ...storedNotifications.filter((notification) => !storedSystemIds.has(notification.id)),
      ],
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las notificaciones.') },
      { status: 500 }
    );
  }
}
