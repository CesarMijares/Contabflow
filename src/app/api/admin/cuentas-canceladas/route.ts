import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';
import { requireActiveSession } from '@/lib/session-guard';
import { safeErrorMessage } from '@/lib/http-error';
import { DeletionError, deleteCancelledCompany, listDeletionCandidates, previewDeletion } from '@/lib/account-deletion-admin';

/**
 * Cuentas canceladas listas para borrar (ítem 63). Solo administradores de la plataforma
 * (correo en ADMIN_PANEL_EMAILS y verificado), con sesión activa. Nada se borra solo:
 * GET lista y muestra la vista previa; POST borra una empresa tras escribir su RUC.
 */

const clean = (value: unknown) => String(value ?? '').trim();

async function requirePlatformAdmin(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new DeletionError('No autorizado.', 401);
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const user = await adminAuth.getUser(decoded.uid);
  // Falla cerrado: los permisos guardados en el perfil no bastan para borrar cuentas.
  if (!isAdminPanelUser(user)) throw new DeletionError('Solo un administrador de la plataforma puede borrar cuentas.', 403);
  await requireActiveSession(request, decoded.uid);
  return { uid: decoded.uid, email: user.email || '' };
}

function failure(error: any, fallback: string) {
  if (error instanceof DeletionError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error?.status === 401 || error?.status === 403) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin(request);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (companyId) {
      const preview = await previewDeletion(companyId);
      if (!preview) return NextResponse.json({ error: 'La empresa no existe.' }, { status: 404 });
      return NextResponse.json({ preview });
    }
    const [candidates, recent] = await Promise.all([
      listDeletionCandidates(),
      adminDb.collection('account_deletions').orderBy('deletedAt', 'desc').limit(20).get(),
    ]);
    return NextResponse.json({
      candidates,
      deleted: recent.docs.map((d) => {
        const r = d.data();
        return { ...r, deletedAt: r.deletedAt?.toDate?.()?.toISOString?.() ?? null };
      }),
    });
  } catch (error: any) {
    return failure(error, 'No se pudieron cargar las cuentas canceladas.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requirePlatformAdmin(request);
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const company = (await adminDb.collection('companies').doc(companyId).get()).data();
    if (!company) return NextResponse.json({ error: 'La empresa no existe o ya fue borrada.' }, { status: 404 });
    // Confirmación escrita: el RUC de la empresa (o su id si no tiene RUC).
    const expected = clean(company.ruc) || companyId;
    if (clean(body.confirmacion) !== expected) {
      return NextResponse.json({ error: 'Escribe el RUC de la empresa para confirmar el borrado.' }, { status: 400 });
    }
    const result = await deleteCancelledCompany(companyId, admin.uid);
    console.info('[cuentas-canceladas] empresa borrada', { companyId, by: admin.uid, docs: result.docs, blobs: result.blobs });
    return NextResponse.json({ success: true, result });
  } catch (error: any) {
    return failure(error, 'No se pudo borrar la cuenta.');
  }
}
