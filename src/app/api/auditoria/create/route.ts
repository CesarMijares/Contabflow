import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const action = clean(body.action);
    const moduleName = clean(body.module);
    const description = clean(body.description);

    if (!companyId || !action || !moduleName || !description) {
      return NextResponse.json(
        { error: 'Empresa, accion, modulo y descripcion son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite registrar auditoria.'
    );

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action,
      module: moduleName,
      description,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo registrar auditoria.') },
      { status: 500 }
    );
  }
}
