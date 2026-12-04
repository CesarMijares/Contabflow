import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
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

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    const membershipSnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('users')
      .doc(decoded.uid)
      .get();

    if (!membershipSnap.exists) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa.' }, { status: 403 });
    }

    const companySnap = await adminDb.collection('companies').doc(companyId).get();
    if (!companySnap.exists) {
      return NextResponse.json({ error: 'La empresa no existe.' }, { status: 404 });
    }
    if (String(companySnap.data()?.status || 'active').toLowerCase() === 'inactive') {
      return NextResponse.json({ error: 'No puedes seleccionar una empresa inactiva.' }, { status: 409 });
    }

    await adminDb.collection('users').doc(decoded.uid).set(
      {
        activeCompanyId: companyId,
        role: membershipSnap.data()?.role || null,
      },
      { merge: true }
    );

    return NextResponse.json({ success: true, companyId, role: membershipSnap.data()?.role || null });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo seleccionar la empresa.') },
      { status: 500 }
    );
  }
}
