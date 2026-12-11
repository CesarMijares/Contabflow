import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar periodos contables.'
    );
    await requireCompanyPlan(companyId, 'trial', 'Periodos', 'consultar periodos contables');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [closedPeriodsSnap, entriesSnap] = await Promise.all([
      companyRef.collection('closed_periods').orderBy('periodId', 'desc').get(),
      // Solo fecha y estado: es lo que usa la pantalla (menos datos por la red).
      companyRef.collection('journal_entries').select('date', 'status').get(),
    ]);

    return NextResponse.json({
      closedPeriods: closedPeriodsSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          year: Number(data.year ?? 0),
          month: Number(data.month ?? 0),
          periodId: clean(data.periodId) || docSnap.id,
          startDate: clean(data.startDate),
          endDate: clean(data.endDate),
          status: clean(data.status),
          closedAt: serializeTimestamp(data.closedAt),
          closedBy: clean(data.closedBy),
        };
      }),
      journalEntries: entriesSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          date: clean(data.date),
          status: clean(data.status),
        };
      }),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar los periodos.') },
      { status: 500 }
    );
  }
}
