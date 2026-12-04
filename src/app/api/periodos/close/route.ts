import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();
const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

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

    if (!companyId || !periodId) {
      return NextResponse.json({ error: 'Empresa y periodo son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite cerrar periodos contables.'
    );
    await requireCompanyPlan(companyId, 'trial', 'Periodos', 'cerrar periodos contables');

    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('closed_periods')
      .doc(periodId)
      .set(
        {
          periodId,
          year: numberValue(body.year),
          month: numberValue(body.month),
          startDate: clean(body.startDate),
          endDate: clean(body.endDate),
          status: 'CLOSED',
          entriesCount: numberValue(body.entriesCount),
          closedBy: decoded.uid,
          closedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CLOSE_PERIOD',
      module: 'Periodos Contables',
      description: `Cerro el periodo ${periodId}.`,
    });

    return NextResponse.json({ success: true, periodId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cerrar el periodo.') },
      { status: 500 }
    );
  }
}
