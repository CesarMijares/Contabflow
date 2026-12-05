import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';

type Params = { params: Promise<{ guiaId: string }> };
const clean = (value: unknown) => String(value ?? '').trim();

/** Elimina una guía de remisión que el SRI no tiene (borrador o rechazada) */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { guiaId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !guiaId) return NextResponse.json({ error: 'Empresa y guía son obligatorias.' }, { status: 400 });
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite eliminar guías de remisión.');
    await requireCompanyPlan(companyId, 'basic', 'Guías de remisión', 'eliminar guías de remisión');

    const notaRef = adminDb.collection('companies').doc(companyId).collection('guiasRemision').doc(guiaId);
    const nota = (await notaRef.get()).data();
    if (!nota) return NextResponse.json({ error: 'Guía de remisión no encontrada.' }, { status: 404 });
    const estadoSri = clean(nota.estadoSRI).toUpperCase();
    if (clean(nota.estado) === 'Emitida' || ['AUTORIZADO', 'PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'].includes(estadoSri)) {
      return NextResponse.json({ error: 'No se puede eliminar una guía autorizada o en proceso en el SRI.' }, { status: 409 });
    }
    await notaRef.delete();
    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Guías de remisión',
      description: `Eliminó la guía de remisión ${clean(nota.numero) || guiaId}.`,
    });
    return NextResponse.json({ success: true, guiaId });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo eliminar la guía de remisión.') }, { status: 500 });
  }
}
