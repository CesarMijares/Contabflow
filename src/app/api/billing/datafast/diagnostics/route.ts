import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { getDatafastDiagnostics } from '@/lib/datafast';

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const userSnap = await adminDb.collection('users').doc(decoded.uid).get();

  if (!userSnap.exists) {
    throw new Error('No se encontró el perfil del usuario.');
  }

  return decoded;
}

export async function GET(request: NextRequest) {
  try {
    await requireUser(request);

    return NextResponse.json({
      diagnostics: getDatafastDiagnostics(),
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo diagnosticar Datafast.' },
      { status: 401 }
    );
  }
}
