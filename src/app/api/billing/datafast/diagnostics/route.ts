import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';
import { HttpError } from '@/lib/http-error';
import { getDatafastDiagnostics } from '@/lib/datafast';

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  // Diagnóstico de la pasarela: solo administradores de la plataforma.
  const authUser = await adminAuth.getUser(decoded.uid);
  if (!isAdminPanelUser(authUser)) {
    throw new HttpError('No tienes permisos para el diagnóstico de pagos.', 403, 'ADMIN_ONLY');
  }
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
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo diagnosticar Datafast.') },
      { status: 401 }
    );
  }
}
