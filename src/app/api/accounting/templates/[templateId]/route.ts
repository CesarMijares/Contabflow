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

type Params = { params: Promise<{ templateId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { templateId } = await params;
    const companyId = request.nextUrl.searchParams.get('companyId');
    if (!companyId) {
      throwAccountingError('TPL-003', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const snap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_templates')
      .doc(templateId)
      .get();

    if (!snap.exists) {
      return NextResponse.json({ error: 'Plantilla no encontrada.' }, { status: 404 });
    }

    return NextResponse.json({ id: snap.id, ...snap.data() });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar la plantilla.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { templateId } = await params;
    const { companyId, name, description, lines } = await request.json();
    if (!companyId || !name) {
      throwAccountingError('TPL-004', 'Faltan datos requeridos para actualizar la plantilla.');
    }

    await requireMembership(companyId, uid);

    const normalizedLines = normalizeLines(lines ?? []);
    const metadata = calculateDraftMetadata(normalizedLines);

    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_templates')
      .doc(templateId)
      .update({
        name,
        description: description ?? '',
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
      description: `Actualizó la plantilla contable ${name}.`,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar la plantilla.') },
      { status: error.code ? 400 : 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const { uid } = await getAuthContext(request);
    await requireActiveSession(request, uid);
    const { templateId } = await params;
    const companyId = request.nextUrl.searchParams.get('companyId');
    if (!companyId) {
      throwAccountingError('TPL-005', 'No se recibió la empresa activa.');
    }

    await requireMembership(companyId, uid);

    const templateRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('accounting_templates')
      .doc(templateId);

    const templateSnap = await templateRef.get();
    if (!templateSnap.exists) {
      return NextResponse.json({ error: 'Plantilla no encontrada.' }, { status: 404 });
    }

    const templateData = templateSnap.data() ?? {};
    await templateRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'ELIMINAR',
      module: 'Asientos',
      description: `Eliminó la plantilla contable ${templateData.name ?? templateId}.`,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar la plantilla.') },
      { status: error.code ? 400 : 500 }
    );
  }
}
