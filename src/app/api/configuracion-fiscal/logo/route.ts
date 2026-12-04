import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { MAX_LOGO_BYTES, deleteCompanyLogo, readCompanyLogo, saveCompanyLogo } from '@/lib/company-logo';

/** Logo del emisor (sale en el RIDE). GET: vista previa · POST: subir · DELETE: quitar. */

const EDIT_ROLES = ['owner', 'admin', 'accountant', 'contador'] as const;

async function authenticate(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  return adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
}

const companyIdFrom = (request: NextRequest) =>
  String(request.nextUrl.searchParams.get('companyId') || '').trim();

export async function GET(request: NextRequest) {
  try {
    const decoded = await authenticate(request);
    if (!decoded) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const companyId = companyIdFrom(request);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await requireCompanyRole(companyId, decoded.uid, [...EDIT_ROLES], 'No tienes acceso a esta empresa.');

    const firma = (await adminDb.collection('companies').doc(companyId).collection('config').doc('perfil_firma').get()).data();
    const logo = await readCompanyLogo(companyId, firma?.logo_pathname);
    if (!logo) return new NextResponse(null, { status: 404 });
    return new NextResponse(Buffer.from(logo.bytes), {
      headers: {
        'Content-Type': logo.type === 'png' ? 'image/png' : 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo leer el logo.') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await authenticate(request);
    if (!decoded) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    await enforceRateLimit('upload', decoded.uid);

    const formData = await request.formData();
    const companyId = String(formData.get('companyId') || '').trim();
    const file = formData.get('file');
    if (!companyId || !(file instanceof Blob)) {
      return NextResponse.json({ error: 'Empresa y archivo son obligatorios.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, [...EDIT_ROLES], 'Tu rol no permite cambiar el logo.');
    await requireCompanyPlan(companyId, 'basic', 'Configuracion fiscal', 'cambiar el logo');

    if (file.size > MAX_LOGO_BYTES) {
      return NextResponse.json({ error: 'El logo debe pesar 100 KB o menos.' }, { status: 400 });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let type: 'png' | 'jpg';
    try {
      type = await saveCompanyLogo(companyId, bytes, decoded.uid);
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CONFIGURAR',
      module: 'Configuracion Fiscal',
      description: `Actualizo el logo del emisor (${type.toUpperCase()}, ${Math.round(bytes.length / 1024)} KB).`,
    });
    return NextResponse.json({ success: true, type, size: bytes.length });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo guardar el logo.') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const decoded = await authenticate(request);
    if (!decoded) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const companyId = companyIdFrom(request);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await requireCompanyRole(companyId, decoded.uid, [...EDIT_ROLES], 'Tu rol no permite cambiar el logo.');
    await deleteCompanyLogo(companyId);
    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CONFIGURAR',
      module: 'Configuracion Fiscal',
      description: 'Quito el logo del emisor.',
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo quitar el logo.') }, { status: 500 });
  }
}
