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
      throwAccountingError('TPL-001', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const snapshot = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_templates')
      .orderBy('updatedAt', 'desc')
      .get();

    return NextResponse.json(
      snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
    );
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las plantillas.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { companyId, name, description, lines, sourceEntryId } = await request.json();

    if (!companyId || !name) {
      throwAccountingError('TPL-002', 'Faltan datos requeridos para guardar la plantilla.');
    }

    await requireMembership(companyId, uid);

    const normalizedLines = normalizeLines(lines ?? []);
    const metadata = calculateDraftMetadata(normalizedLines);

    const templateRef = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_templates')
      .add({
        name,
        description: description ?? '',
        lines: normalizedLines,
        totals: metadata.totals,
        lineCount: metadata.lineCount,
        sourceEntryId: sourceEntryId ?? null,
        createdBy: uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CREAR',
      module: 'Asientos',
      description: `Creó la plantilla contable ${name}.`,
    });

    return NextResponse.json({ success: true, templateId: templateRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar la plantilla.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
