import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ entryId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

function serializeTimestamp(value: any) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return null;
}

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { entryId } = await params;
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId || !entryId) {
      return NextResponse.json({ error: 'Empresa y asiento son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar asientos contables.'
    );
    await requireCompanyPlan(companyId, 'trial', 'Libro Diario', 'consultar asientos contables');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const entrySnap = await companyRef.collection('journal_entries').doc(entryId).get();
    if (!entrySnap.exists) {
      return NextResponse.json({ error: 'Asiento no encontrado.' }, { status: 404 });
    }

    const entryData = entrySnap.data() ?? {};
    const linesSnap = await companyRef
      .collection('journal_lines')
      .where('entryId', '==', entryId)
      .get();

    const lines = linesSnap.docs
      .map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          entryId: clean(data.entryId),
          accountId: clean(data.accountId),
          accountCode: clean(data.accountCode),
          accountName: clean(data.accountName),
          debe: Number(data.debe ?? 0),
          haber: Number(data.haber ?? 0),
        };
      })
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode));

    return NextResponse.json({
      entry: {
        id: entrySnap.id,
        status: clean(entryData.status) || 'DRAFT',
        description: clean(entryData.description),
        date: clean(entryData.date),
        ref: entryData.ref ?? entryData.reference ?? null,
        totals: {
          debe: Number(entryData.totals?.debe ?? 0),
          haber: Number(entryData.totals?.haber ?? 0),
        },
        createdAt: serializeTimestamp(entryData.createdAt),
        lines,
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el asiento contable.') },
      { status: 500 }
    );
  }
}
