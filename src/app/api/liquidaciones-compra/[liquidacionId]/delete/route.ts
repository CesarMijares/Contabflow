import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { releaseSettlementClaim } from '@/lib/purchase-settlement-authorized';

type Params = { params: Promise<{ liquidacionId: string }> };
const clean = (value: unknown) => String(value ?? '').trim();

/** Elimina una liquidación de compra que el SRI no tiene (borrador o rechazada) y libera la compra. */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { liquidacionId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !liquidacionId) return NextResponse.json({ error: 'Empresa y liquidación son obligatorias.' }, { status: 400 });
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite eliminar liquidaciones de compra.');
    await requireCompanyPlan(companyId, 'basic', 'Liquidaciones de compra', 'eliminar liquidaciones de compra');

    const notaRef = adminDb.collection('companies').doc(companyId).collection('liquidacionesCompra').doc(liquidacionId);
    const nota = (await notaRef.get()).data();
    if (!nota) return NextResponse.json({ error: 'Liquidación de compra no encontrada.' }, { status: 404 });
    const estadoSri = clean(nota.estadoSRI).toUpperCase();
    if (clean(nota.estado) === 'Emitida' || ['AUTORIZADO', 'PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'].includes(estadoSri)) {
      return NextResponse.json({ error: 'No se puede eliminar una liquidación autorizada o en proceso en el SRI.' }, { status: 409 });
    }
    await notaRef.delete();
    await releaseSettlementClaim(companyId, clean(nota.compraId), liquidacionId);
    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Liquidaciones de compra',
      description: `Eliminó la liquidación de compra ${clean(nota.numero) || liquidacionId}.`,
    });
    return NextResponse.json({ success: true, liquidacionId });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo eliminar la liquidación de compra.') }, { status: 500 });
  }
}
