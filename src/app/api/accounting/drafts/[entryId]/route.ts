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

type Params = { params: Promise<{ entryId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { entryId } = await params;
    const companyId = request.nextUrl.searchParams.get('companyId');

    if (!companyId) {
      throwAccountingError('DRF-002', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const entrySnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('journal_entries')
      .doc(entryId)
      .get();

    if (!entrySnap.exists) {
      return NextResponse.json({ error: 'Borrador no encontrado.' }, { status: 404 });
    }

    return NextResponse.json({ id: entrySnap.id, ...entrySnap.data() });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el borrador.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { entryId } = await params;
    const { companyId, date, description, reference, lines } = await request.json();

    if (!companyId || !date || !description) {
      throwAccountingError('DRF-003', 'Faltan datos requeridos para actualizar el borrador.');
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

    const normalizedLines = normalizeLines(lines ?? []);
    const metadata = calculateDraftMetadata(normalizedLines);

    await entryRef.update({
      date,
      description,
      ref: reference ?? null,
      reference: reference ?? null,
      draftLines: normalizedLines,
      totals: metadata.totals,
      lineCount: metadata.lineCount,
      isBalanced: metadata.isBalanced,
      validationErrors: metadata.validationErrors,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EDITAR',
      module: 'Asientos',
      description: `Actualizó el borrador contable ${entryId}.`,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar el borrador.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { entryId } = await params;
    const companyId = request.nextUrl.searchParams.get('companyId');

    if (!companyId) {
      throwAccountingError('DRF-004', 'No se recibió la empresa activa.');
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

    await entryRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'ELIMINAR',
      module: 'Asientos',
      description: `Eliminó el borrador contable ${entryId}.`,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar el borrador.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
