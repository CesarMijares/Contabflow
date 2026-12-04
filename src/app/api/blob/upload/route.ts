import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { put } from '@vercel/blob';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';

type UploadScope =
  | 'billing-proof'
  | 'company-logo'
  | 'fiscal-certificate'
  | 'product-image'
  | 'purchase-invoice'
  | 'sales-invoice'
  | 'scanned-document';

async function requireAuth(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }

  const token = authHeader.split('Bearer ')[1];
  return adminAuth.verifyIdToken(token);
}

async function requireMembership(companyId: string, uid: string) {
  const membershipSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid)
    .get();

  if (!membershipSnap.exists) {
    throw new Error('No tienes acceso a esta empresa.');
  }

  return membershipSnap.data() as Record<string, any>;
}

function sanitizeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '-');
}

function getPathname(scope: UploadScope, companyId: string, fileName: string) {
  const safeName = sanitizeFileName(fileName);
  const timestamp = Date.now();

  switch (scope) {
    case 'billing-proof':
      return `billing-proofs/${companyId}/${timestamp}-${safeName}`;
    case 'company-logo':
      return `company-assets/${companyId}/logo/${timestamp}-${safeName}`;
    case 'fiscal-certificate':
      return `company-assets/${companyId}/certificado/${timestamp}-${safeName}`;
    case 'product-image':
      return `company-assets/${companyId}/productos/${timestamp}-${safeName}`;
    case 'purchase-invoice':
      return `company-assets/${companyId}/facturas-compras/${timestamp}-${safeName}`;
    case 'sales-invoice':
      return `company-assets/${companyId}/facturas-ventas/${timestamp}-${safeName}`;
    case 'scanned-document':
      return `company-assets/${companyId}/documentos-escaneados/${timestamp}-${safeName}`;
    default:
      return `uploads/${companyId}/${timestamp}-${safeName}`;
  }
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await requireAuth(request);
    await requireActiveSession(request, decoded.uid);
    await enforceRateLimit('upload', decoded.uid);
    const formData = await request.formData();
    const file = formData.get('file');
    const companyId = String(formData.get('companyId') || '').trim();
    const scope = String(formData.get('scope') || '').trim() as UploadScope;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Archivo no enviado.' }, { status: 400 });
    }

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    if (!['billing-proof', 'company-logo', 'fiscal-certificate', 'product-image', 'purchase-invoice', 'sales-invoice', 'scanned-document'].includes(scope)) {
      return NextResponse.json({ error: 'Scope invalido.' }, { status: 400 });
    }

    const isDocumentScope = ['purchase-invoice', 'sales-invoice', 'scanned-document'].includes(scope);
    const isSupportedDocument = file.type.startsWith('image/') || file.type === 'application/pdf';

    if (scope === 'product-image' && !file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'La imagen del producto debe ser JPG, PNG o WebP.' }, { status: 400 });
    }

    if (isDocumentScope && !isSupportedDocument) {
      return NextResponse.json({ error: 'El documento debe ser imagen o PDF.' }, { status: 400 });
    }

    if (scope === 'product-image' && file.size > 2 * 1024 * 1024) {
      return NextResponse.json({ error: 'La imagen del producto no debe superar 2 MB.' }, { status: 400 });
    }

    if (isDocumentScope && file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: 'El documento no debe superar 10 MB.' }, { status: 400 });
    }

    const membership = await requireMembership(companyId, decoded.uid);
    const role = String(membership.role || '').toLowerCase();

    if (
      scope !== 'billing-proof' &&
      !['owner', 'admin', 'accountant', 'contador'].includes(role)
    ) {
      return NextResponse.json(
        { error: 'Tu rol no permite cargar este archivo.' },
        { status: 403 }
      );
    }

    const pathname = getPathname(scope, companyId, file.name);
    const blob = await put(pathname, file, {
      access: 'private',
      addRandomSuffix: false,
      contentType: file.type || undefined,
    });

    return NextResponse.json({
      success: true,
      pathname: blob.pathname,
      url: blob.url,
      downloadPath: `/api/blob/file?companyId=${encodeURIComponent(companyId)}&pathname=${encodeURIComponent(blob.pathname)}`,
      contentType: file.type || 'application/octet-stream',
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el archivo.') },
      { status: 500 }
    );
  }
}
