import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { touchActivity } from '@/lib/usage-admin';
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
      'Tu rol no permite consultar la empresa activa.'
    );
    // Analítica de uso (ítem 58): un registro por persona y por día, sin esperar a que termine.
    const actividad = touchActivity(companyId, decoded.uid);

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, notificationsSnap] = await Promise.all([
      companyRef.get(),
      companyRef.collection('notifications').orderBy('createdAt', 'desc').limit(10).get(),
    ]);

    if (!companySnap.exists) {
      return NextResponse.json({ error: 'Empresa no encontrada.' }, { status: 404 });
    }

    const company = companySnap.data() ?? {};

    const storedNotifications = notificationsSnap.docs.map((docSnap) => {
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
      company,
      storedById,
    });

    const notifications = [...operationalNotifications, ...storedNotifications]
      .filter((notification) => notification.isActive !== false)
      .slice(0, 10);

    await actividad;
    return NextResponse.json({
      company: {
        id: companySnap.id,
        name: clean(company.name),
        ruc: clean(company.ruc),
        currency: clean(company.currency) || 'USD',
        plan: clean(company.plan) || 'trial',
        planActivatedAt: serializeTimestamp(company.planActivatedAt),
        planExpiresAt: serializeTimestamp(company.planExpiresAt),
        subscriptionStatus: clean(company.subscriptionStatus) || 'trialing',
      },
      notifications,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar la barra principal.') },
      { status: 500 }
    );
  }
}
