import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const periodId = clean(body.periodId);
    const motivo = clean(body.motivo).slice(0, 300);

    if (!companyId || !periodId) {
      return NextResponse.json({ error: 'Empresa y periodo son obligatorios.' }, { status: 400 });
    }
    if (motivo.length < 5) {
      return NextResponse.json({ error: 'Escribe el motivo de la reapertura (mínimo 5 caracteres). Queda en auditoría.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite reabrir periodos contables.'
    );
    await requireCompanyPlan(companyId, 'trial', 'Periodos', 'reabrir periodos contables');

    const periodRef = adminDb.collection('companies').doc(companyId).collection('closed_periods').doc(periodId);
    const periodSnap = await periodRef.get();
    if (!periodSnap.exists) {
      return NextResponse.json({ error: 'Periodo cerrado no encontrado.' }, { status: 404 });
    }

    await periodRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'REOPEN_PERIOD',
      module: 'Periodos Contables',
      description: `Reabrio el periodo ${periodId}. Motivo: ${motivo}`,
    });

    return NextResponse.json({ success: true, periodId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo reabrir el periodo.') },
      { status: 500 }
    );
  }
}
