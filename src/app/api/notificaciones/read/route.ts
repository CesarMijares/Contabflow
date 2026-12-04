import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const notificationIds = Array.isArray(body.notificationIds)
      ? body.notificationIds.map(clean).filter(Boolean)
      : [clean(body.notificationId)].filter(Boolean);

    if (!companyId || notificationIds.length === 0) {
      return NextResponse.json({ error: 'Empresa y notificacion son obligatorias.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite marcar notificaciones.'
    );

    const companyRef = adminDb.collection('companies').doc(companyId);
    const batch = adminDb.batch();

    for (const notificationId of notificationIds) {
      batch.set(
        companyRef.collection('notifications').doc(notificationId),
        { readBy: FieldValue.arrayUnion(decoded.uid) },
        { merge: true }
      );
    }

    await batch.commit();

    return NextResponse.json({ success: true, count: notificationIds.length });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo marcar la notificacion.') },
      { status: 500 }
    );
  }
}
