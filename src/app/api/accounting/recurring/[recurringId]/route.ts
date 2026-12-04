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

type Params = { params: Promise<{ recurringId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { recurringId } = await params;
    const companyId = request.nextUrl.searchParams.get('companyId');
    if (!companyId) {
      throwAccountingError('REC-003', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const snap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_recurring_entries')
      .doc(recurringId)
      .get();

    if (!snap.exists) {
      return NextResponse.json({ error: 'Asiento recurrente no encontrado.' }, { status: 404 });
    }

    return NextResponse.json({ id: snap.id, ...snap.data() });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el asiento recurrente.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { recurringId } = await params;
    const { companyId, name, description, frequency, nextRunDate, lines, isActive } =
      await request.json();

    if (!companyId || !name || !frequency || !nextRunDate) {
      throwAccountingError('REC-004', 'Faltan datos requeridos para actualizar el recurrente.');
    }

    await requireMembership(companyId, uid);
    const normalizedLines = normalizeLines(lines ?? []);
    const metadata = calculateDraftMetadata(normalizedLines);

    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_recurring_entries')
      .doc(recurringId)
      .update({
        name,
        description: description ?? '',
        frequency,
        nextRunDate,
        isActive: isActive !== false,
        lines: normalizedLines,
        totals: metadata.totals,
        lineCount: metadata.lineCount,
        updatedAt: FieldValue.serverTimestamp(),
      });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EDITAR',
      module: 'Asientos',
      description: `Actualizó el asiento recurrente ${name}.`,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar el asiento recurrente.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { recurringId } = await params;
    const companyId = request.nextUrl.searchParams.get('companyId');
    if (!companyId) {
      throwAccountingError('REC-005', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const recurringRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_recurring_entries')
      .doc(recurringId);

    const recurringSnap = await recurringRef.get();
    if (!recurringSnap.exists) {
      return NextResponse.json({ error: 'Asiento recurrente no encontrado.' }, { status: 404 });
    }

    const recurringData = recurringSnap.data() ?? {};
    await recurringRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'ELIMINAR',
      module: 'Asientos',
      description: `Eliminó el asiento recurrente ${recurringData.name ?? recurringId}.`,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar el asiento recurrente.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
