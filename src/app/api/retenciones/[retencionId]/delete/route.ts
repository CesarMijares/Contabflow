import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { releaseWithholdingClaim } from '@/lib/withholding-authorized';

type Params = { params: Promise<{ retencionId: string }> };
const clean = (value: unknown) => String(value ?? '').trim();

/** Elimina una retención que el SRI no tiene (borrador o rechazada) y libera la compra. */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { retencionId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !retencionId) return NextResponse.json({ error: 'Empresa y retención son obligatorias.' }, { status: 400 });
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite eliminar retenciones.');
    await requireCompanyPlan(companyId, 'basic', 'Retenciones', 'eliminar retenciones');

    const notaRef = adminDb.collection('companies').doc(companyId).collection('retenciones').doc(retencionId);
    const nota = (await notaRef.get()).data();
    if (!nota) return NextResponse.json({ error: 'Retención no encontrada.' }, { status: 404 });
    const estadoSri = clean(nota.estadoSRI).toUpperCase();
    if (clean(nota.estado) === 'Emitida' || ['AUTORIZADO', 'PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'].includes(estadoSri)) {
      return NextResponse.json({ error: 'No se puede eliminar una retención autorizada o en proceso en el SRI.' }, { status: 409 });
    }
    await notaRef.delete();
    await releaseWithholdingClaim(companyId, clean(nota.compraId), retencionId);
    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Retenciones',
      description: `Eliminó la retención ${clean(nota.numero) || retencionId}.`,
    });
    return NextResponse.json({ success: true, retencionId });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo eliminar la retención.') }, { status: 500 });
  }
}
