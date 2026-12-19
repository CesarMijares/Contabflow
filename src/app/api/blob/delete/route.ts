import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { del } from '@vercel/blob';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { isCertificatePath, pathnameBelongsToCompany } from '@/lib/blob-files';

async function requireAuth(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }

  const token = authHeader.split('Bearer ')[1];
  return adminAuth.verifyIdToken(token);
}

async function requireWriteAccess(companyId: string, uid: string) {
  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  if (!membershipSnap.exists) {
    throw new Error('No tienes acceso a esta empresa.');
  }

  const role = String(membershipSnap.data()?.role || '').toLowerCase();
  if (!['owner', 'admin', 'accountant', 'contador'].includes(role)) {
    throw new Error('Tu rol no permite eliminar este archivo.');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const decoded = await requireAuth(request);
    await requireActiveSession(request, decoded.uid);
    const body = await request.json().catch(() => ({}));
    const companyId = String(body.companyId || '').trim();
    const pathname = String(body.pathname || '').trim();

    if (!companyId || !pathname) {
      return NextResponse.json(
        { error: 'companyId y pathname son obligatorios.' },
        { status: 400 }
      );
    }

    if (!pathnameBelongsToCompany(pathname, companyId, ['company-assets']) || isCertificatePath(pathname)) {
      return NextResponse.json(
        { error: 'El archivo no pertenece a la empresa indicada.' },
        { status: 403 }
      );
    }

    await requireWriteAccess(companyId, decoded.uid);
    await del(pathname);

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar el archivo.') },
      { status: 500 }
    );
  }
}
