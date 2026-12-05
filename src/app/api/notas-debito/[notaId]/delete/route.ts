import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';

type Params = { params: Promise<{ notaId: string }> };
const clean = (value: unknown) => String(value ?? '').trim();

/** Elimina una nota de débito que el SRI no tiene (borrador o rechazada). */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { notaId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId || !notaId) return NextResponse.json({ error: 'Empresa y nota son obligatorias.' }, { status: 400 });
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite eliminar notas de débito.');
    await requireCompanyPlan(companyId, 'basic', 'Notas de Débito', 'eliminar notas de débito');

    const notaRef = adminDb.collection('companies').doc(companyId).collection('notasDebito').doc(notaId);
    const nota = (await notaRef.get()).data();
    if (!nota) return NextResponse.json({ error: 'Nota de débito no encontrada.' }, { status: 404 });
    const estadoSri = clean(nota.estadoSRI).toUpperCase();
    if (clean(nota.estado) === 'Emitida' || ['AUTORIZADO', 'PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'].includes(estadoSri)) {
      return NextResponse.json({ error: 'No se puede eliminar una nota de débito autorizada o en proceso en el SRI.' }, { status: 409 });
    }
    await notaRef.delete();
    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Notas de Débito',
      description: `Eliminó la nota de débito ${clean(nota.numero) || notaId}.`,
    });
    return NextResponse.json({ success: true, notaId });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo eliminar la nota de débito.') }, { status: 500 });
  }
}
