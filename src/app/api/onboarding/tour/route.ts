import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const allowedFields = new Set(['interactiveTourDismissedAt', 'interactiveTourCompletedAt']);

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const field = String(body.field || '');

    if (!allowedFields.has(field)) {
      return NextResponse.json({ error: 'Decision del recorrido no valida.' }, { status: 400 });
    }

    await adminDb.collection('users').doc(decoded.uid).set(
      {
        wizard: {
          [field]: FieldValue.serverTimestamp(),
          interactiveTourUpdatedAt: FieldValue.serverTimestamp(),
        },
      },
      { merge: true }
    );

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar el estado del recorrido.') },
      { status: 500 }
    );
  }
}
