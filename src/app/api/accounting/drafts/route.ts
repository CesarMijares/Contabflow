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

export async function POST(request: NextRequest) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { companyId, date, description, reference, lines } = await request.json();

    if (!companyId || !date || !description) {
      throwAccountingError('DRF-001', 'Faltan datos requeridos para guardar el borrador.');
    }

    await requireMembership(companyId, uid);

    const normalizedLines = normalizeLines(lines ?? []);
    const metadata = calculateDraftMetadata(normalizedLines);

    const entryRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('journal_entries')
      .doc();

    await entryRef.set({
      companyId,
      date,
      description,
      status: 'DRAFT',
      ref: reference ?? null,
      reference: reference ?? null,
      draftLines: normalizedLines,
      totals: metadata.totals,
      lineCount: metadata.lineCount,
      isBalanced: metadata.isBalanced,
      validationErrors: metadata.validationErrors,
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CREAR',
      module: 'Asientos',
      description: `Creó el borrador contable ${entryRef.id}.`,
    });

    return NextResponse.json({ success: true, entryId: entryRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar el borrador.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
