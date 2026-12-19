import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { put } from '@vercel/blob';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { buildPathname, isUploadScope, SCOPE_RULES, validateUpload } from '@/lib/blob-files';

/**
 * Sube un archivo privado de una empresa: comprobantes de pago, imágenes de productos,
 * facturas de compras y ventas (sales-invoice) y documentos escaneados (scanned-document).
 * El certificado .p12 y el logo ya no pasan por aquí: se guardan cifrados en Firestore.
 */

async function requireAuth(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado');
  }
  return adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
}

async function requireMembership(companyId: string, uid: string) {
  const membershipSnap = await adminDb.collection('companies').doc(companyId).collection('users').doc(uid).get();
  if (!membershipSnap.exists) {
    throw new Error('No tienes acceso a esta empresa.');
  }
  return membershipSnap.data() as Record<string, any>;
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await requireAuth(request);
    await requireActiveSession(request, decoded.uid);
    await enforceRateLimit('upload', decoded.uid);
    const formData = await request.formData();
    const file = formData.get('file');
    const companyId = String(formData.get('companyId') || '').trim();
    const scope = String(formData.get('scope') || '').trim();

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Archivo no enviado.' }, { status: 400 });
    }
    if (!companyId || !/^[A-Za-z0-9_-]{1,128}$/.test(companyId)) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }
    if (!isUploadScope(scope)) {
      return NextResponse.json({ error: 'Scope invalido.' }, { status: 400 });
    }
    // Antes de leer el archivo completo, para no cargar en memoria algo enorme.
    if (file.size > SCOPE_RULES[scope].maxBytes) {
      return NextResponse.json({ error: `El archivo no debe superar ${SCOPE_RULES[scope].maxBytes / (1024 * 1024)} MB.` }, { status: 400 });
    }

    const membership = await requireMembership(companyId, decoded.uid);
    const role = String(membership.role || '').toLowerCase();
    if (scope !== 'billing-proof' && !['owner', 'admin', 'accountant', 'contador'].includes(role)) {
      return NextResponse.json({ error: 'Tu rol no permite cargar este archivo.' }, { status: 403 });
    }

    // Tipo real por los primeros bytes (imagen o application/pdf según el scope).
    const bytes = new Uint8Array(await file.arrayBuffer());
    const checked = validateUpload(scope, bytes);
    if ('error' in checked) {
      return NextResponse.json({ error: checked.error }, { status: 400 });
    }

    const pathname = buildPathname(scope, companyId, file.name, checked.type.ext, `${Date.now()}-${randomUUID().slice(0, 8)}`);
    const blob = await put(pathname, Buffer.from(bytes), {
      access: 'private',
      addRandomSuffix: false,
      contentType: checked.type.mime,
    });

    return NextResponse.json({
      success: true,
      pathname: blob.pathname,
      url: blob.url,
      downloadPath: `/api/blob/file?companyId=${encodeURIComponent(companyId)}&pathname=${encodeURIComponent(blob.pathname)}`,
      contentType: checked.type.mime,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo cargar el archivo.') }, { status: 500 });
  }
}
