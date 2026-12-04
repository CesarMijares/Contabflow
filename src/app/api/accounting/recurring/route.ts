import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import {
  calculateDraftMetadata,
  getAuthContext,
  normalizeLines,
  requireMembership,
  throwAccountingError,
} from '@/lib/accounting-admin';

export async function GET(request: NextRequest) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const companyId = request.nextUrl.searchParams.get('companyId');
    if (!companyId) {
      throwAccountingError('REC-001', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const snapshot = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_recurring_entries')
      .orderBy('updatedAt', 'desc')
      .get();

    return NextResponse.json(snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar los asientos recurrentes.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { companyId, name, description, frequency, nextRunDate, lines, isActive } =
      await request.json();

    if (!companyId || !name || !frequency || !nextRunDate) {
      throwAccountingError('REC-002', 'Faltan datos requeridos para guardar el recurrente.');
    }

    await requireMembership(companyId, uid);
    const normalizedLines = normalizeLines(lines ?? []);
    const metadata = calculateDraftMetadata(normalizedLines);

    const recurringRef = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_recurring_entries')
      .add({
        name,
        description: description ?? '',
        frequency,
        nextRunDate,
        isActive: isActive !== false,
        lines: normalizedLines,
        totals: metadata.totals,
        lineCount: metadata.lineCount,
        createdBy: uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CREAR',
      module: 'Asientos',
      description: `Creó el asiento recurrente ${name}.`,
    });

    return NextResponse.json({ success: true, recurringId: recurringRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar el asiento recurrente.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
