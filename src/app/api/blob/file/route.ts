import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { get } from '@vercel/blob';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { isCertificatePath, pathnameBelongsToCompany, safeFileHeaders } from '@/lib/blob-files';

async function requireAccess(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }

  const token = authHeader.split('Bearer ')[1];
  const decoded = await adminAuth.verifyIdToken(token);

  // Sin acceso especial de plataforma: el equipo interno lee archivos desde la app interna
  // (admin.iatalenthub.com) con su propio permiso y bitácora, no desde la API de clientes.
  // Igual que el resto de la API de la empresa: una sesión revocada ya no lee archivos.
  await requireActiveSession(request, decoded.uid);

  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(decoded.uid)
    .get();

  if (!membershipSnap.exists) {
    throw new Error('No tienes acceso a este archivo.');
  }

  return { uid: decoded.uid };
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

    // El .p12 de firma solo lo lee el servidor al firmar; no se entrega a nadie.
    if (isCertificatePath(pathname)) {
      return NextResponse.json({ error: 'El certificado de firma electrónica no se descarga.' }, { status: 403 });
    }

    await requireAccess(request, companyId);

    // Aislamiento de tenant: un miembro solo puede leer archivos guardados bajo SU empresa.
    if (!pathnameBelongsToCompany(pathname, companyId)) {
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
      headers: { ...safeFileHeaders(result.blob.contentType, pathname), ETag: result.blob.etag },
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
