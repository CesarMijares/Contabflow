import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ recordId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

async function requireAuditAdmin(companyId: string, uid: string, action: string) {
  await requireCompanyRole(
    companyId,
    uid,
    ['owner', 'admin'],
    `Tu rol no permite ${action} registros de auditoria.`
  );
  await requireCompanyPlan(companyId, 'pro', 'Auditoria', `${action} registros de auditoria`);
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { recordId } = await params;
    const body = await request.json();
    const companyId = clean(body.companyId);
    const action = clean(body.action);
    const moduleName = clean(body.module);
    const description = clean(body.description);

    if (!companyId || !recordId || !action || !moduleName || !description) {
      return NextResponse.json({ error: 'Faltan datos requeridos.' }, { status: 400 });
    }

    await requireAuditAdmin(companyId, decoded.uid, 'editar');

    const recordRef = adminDb.collection('companies').doc(companyId).collection('auditoria').doc(recordId);
    const recordSnap = await recordRef.get();
    if (!recordSnap.exists) {
      return NextResponse.json({ error: 'Registro de auditoria no encontrado.' }, { status: 404 });
    }

    await recordRef.update({
      action,
      module: moduleName,
      description,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: decoded.uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'EDITAR',
      module: 'Auditoria',
      description: `Edito el registro de auditoria ${recordId}.`,
    });

    return NextResponse.json({ success: true, recordId });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo actualizar el registro de auditoria.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { recordId } = await params;
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId || !recordId) {
      return NextResponse.json({ error: 'Empresa y registro son obligatorios.' }, { status: 400 });
    }

    await requireAuditAdmin(companyId, decoded.uid, 'eliminar');

    const recordRef = adminDb.collection('companies').doc(companyId).collection('auditoria').doc(recordId);
    const recordSnap = await recordRef.get();
    if (!recordSnap.exists) {
      return NextResponse.json({ error: 'Registro de auditoria no encontrado.' }, { status: 404 });
    }

    await recordRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Auditoria',
      description: `Elimino el registro de auditoria ${recordId}.`,
    });

    return NextResponse.json({ success: true, recordId });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo eliminar el registro de auditoria.' },
      { status: 500 }
    );
  }
}
