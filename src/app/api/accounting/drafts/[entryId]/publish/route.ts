import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { applyCostCentersAdmin } from '@/lib/cost-centers-admin';
import {
  AccountingLineInput,
  calculateDraftMetadata,
  getAuthContext,
  requireMembership,
  validateAccounts,
  validateFiscalRules,
  writePostedEntry,
  throwAccountingError,
} from '@/lib/accounting-admin';

type Params = { params: Promise<{ entryId: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { entryId } = await params;
    const { companyId } = await request.json();

    if (!companyId) {
      throwAccountingError('DRF-005', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const entryRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('journal_entries')
      .doc(entryId);

    const entrySnap = await entryRef.get();
    if (!entrySnap.exists) {
      return NextResponse.json({ error: 'Borrador no encontrado.' }, { status: 404 });
    }

    const entryData = entrySnap.data() ?? {};
    const draftLines = (entryData.draftLines ?? []) as AccountingLineInput[];
    const metadata = calculateDraftMetadata(draftLines);

    if (metadata.validationErrors.length > 0) {
      throwAccountingError(
        'DRF-006',
        'El borrador tiene errores y no se puede publicar.',
        { errors: metadata.validationErrors }
      );
    }

    await validateAccounts(companyId, metadata.lines);
    await validateFiscalRules(companyId, entryData.date, metadata.lines);
    const linesWithCenters = await applyCostCentersAdmin(companyId, metadata.lines);
    await writePostedEntry(
      {
        companyId,
        date: entryData.date,
        description: entryData.description,
        reference: entryData.ref ?? entryData.reference ?? null,
        lines: linesWithCenters,
      },
      uid,
      entryId
    );

    await entryRef.update({
      status: 'POSTED',
      draftLines: FieldValue.delete(),
      validationErrors: [],
      isBalanced: true,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EMITIR',
      module: 'Asientos',
      description: `Publicó el borrador contable ${entryId}.`,
    });

    return NextResponse.json({ success: true, entryId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo publicar el borrador.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
