import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { del } from '@vercel/blob';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { pathnameBelongsToCompany } from '@/lib/blob-files';

type Params = { params: Promise<{ compraId: string }> };

const safeDeleteBlob = async (pathname: string | null | undefined, companyId: string) => {
  // Solo borra archivos de esa empresa, aunque el dato guardado venga alterado.
  if (!pathname || !pathnameBelongsToCompany(String(pathname), companyId, ['company-assets'])) return;
  try {
    await del(pathname);
  } catch {
    // Si el blob ya no existe, igual limpiamos la referencia del documento.
  }
};

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decoded.uid);
    const { compraId } = await params;
    const body = await request.json();
    const companyId = String(body.companyId || '').trim();

    if (!companyId || !compraId) {
      return NextResponse.json(
        { error: 'companyId y compraId son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite eliminar imagenes de compras.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Compras', 'eliminar imagenes de compras');

    const compraRef = adminDb.collection('companies').doc(companyId).collection('compras').doc(compraId);
    const compraSnap = await compraRef.get();
    if (!compraSnap.exists) {
      return NextResponse.json({ error: 'Compra no encontrada.' }, { status: 404 });
    }

    const compra = compraSnap.data() || {};
    const oldPathname = compra.facturaImagenPathname || null;
    if (oldPathname && !String(oldPathname).startsWith(`company-assets/${companyId}/`)) {
      return NextResponse.json(
        { error: 'La imagen no pertenece a la empresa indicada.' },
        { status: 403 }
      );
    }

    await compraRef.update({
      facturaImagenUrl: null,
      facturaImagenPathname: null,
      facturaImagenNombre: null,
      facturaImagenContentType: null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: decoded.uid,
    });

    await safeDeleteBlob(oldPathname, companyId);

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Compras',
      description: `Elimino imagen de factura de compra ${compra.numeroDocumento || compraId}.`,
    });

    return NextResponse.json({
      success: true,
      image: {
        facturaImagenUrl: null,
        facturaImagenPathname: null,
        facturaImagenNombre: null,
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar la imagen.') },
      { status: 500 }
    );
  }
}
