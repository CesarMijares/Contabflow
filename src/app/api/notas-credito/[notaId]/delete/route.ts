import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ notaId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { notaId } = await params;
    const body = await request.json();
    const companyId = clean(body.companyId);

    if (!companyId || !notaId) {
      return NextResponse.json({ error: 'Empresa y nota son obligatorias.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite eliminar notas de credito.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Notas de credito', 'eliminar notas de credito');

    const notaRef = adminDb.collection('companies').doc(companyId).collection('notasCredito').doc(notaId);
    const notaSnap = await notaRef.get();
    if (!notaSnap.exists) {
      return NextResponse.json({ error: 'Nota de credito no encontrada.' }, { status: 404 });
    }

    const nota = notaSnap.data() || {};
    const estadoSri = clean(nota.estadoSRI).toUpperCase();
    // Solo se borran las que el SRI nunca recibió o rechazó. Una autorizada o en proceso
    // debe conservarse (trazabilidad tributaria y numeración).
    if (clean(nota.estado) === 'emitida' || ['AUTORIZADO', 'PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'].includes(estadoSri)) {
      return NextResponse.json(
        { error: 'No se puede eliminar una nota de crédito autorizada o en proceso en el SRI.' },
        { status: 409 }
      );
    }

    await notaRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Notas de credito',
      description: `Elimino la nota de credito ${clean(nota.numero) || notaId}.`,
    });

    return NextResponse.json({ success: true, notaId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar la nota de credito.') },
      { status: 500 }
    );
  }
}
