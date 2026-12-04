import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { get } from '@vercel/blob';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';

async function requireAccess(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }

  const token = authHeader.split('Bearer ')[1];
  const decoded = await adminAuth.verifyIdToken(token);
  const user = await adminAuth.getUser(decoded.uid);

  if (isAdminPanelUser(user)) {
    return { uid: decoded.uid, isPlatformAdmin: true };
  }

  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(decoded.uid)
    .get();

  if (!membershipSnap.exists) {
    throw new Error('No tienes acceso a este archivo.');
  }

  return { uid: decoded.uid, isPlatformAdmin: false };
}

/** Prefijos con los que /api/blob/upload guarda archivos de una empresa. */
function pathnameBelongsToCompany(pathname: string, companyId: string) {
  if (!companyId || /[\\]|(^|\/)\.\.?(\/|$)/.test(pathname) || pathname.startsWith('/')) return false;
  return ['company-assets', 'billing-proofs', 'uploads'].some((root) =>
    pathname.startsWith(`${root}/${companyId}/`)
  );
}

export async function GET(request: NextRequest) {
  try {
    const pathname = request.nextUrl.searchParams.get('pathname');
    const companyId = request.nextUrl.searchParams.get('companyId');

    if (!pathname || !companyId) {
      return NextResponse.json(
        { error: 'pathname y companyId son obligatorios.' },
        { status: 400 }
      );
    }

    const { isPlatformAdmin } = await requireAccess(request, companyId);

    // Aislamiento de tenant: un miembro solo puede leer archivos guardados bajo SU empresa.
    if (!isPlatformAdmin && !pathnameBelongsToCompany(pathname, companyId)) {
      return NextResponse.json(
        { error: 'El archivo no pertenece a la empresa indicada.' },
        { status: 403 }
      );
    }

    const result = await get(pathname, {
      access: 'private',
      ifNoneMatch: request.headers.get('if-none-match') ?? undefined,
    });

    if (!result) {
      return new NextResponse('Not found', { status: 404 });
    }

    if (result.statusCode === 304) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: result.blob.etag,
          'Cache-Control': 'private, no-cache',
        },
      });
    }

    return new NextResponse(result.stream, {
      headers: {
        'Content-Type': result.blob.contentType,
        'X-Content-Type-Options': 'nosniff',
        ETag: result.blob.etag,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo leer el archivo.') },
      { status: 500 }
    );
  }
}
