import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyRole } from '@/lib/api-access';
import { validateEcuadorRuc } from '@/lib/ecuador-ruc';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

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
    const name = clean(body.name);
    const legalName = clean(body.legalName);
    const country = clean(body.country) || 'EC';
    const currency = clean(body.currency) || 'USD';
    const rucValidation = validateEcuadorRuc(clean(body.ruc));

    if (!companyId || !name) {
      return NextResponse.json({ error: 'Empresa y nombre son obligatorios.' }, { status: 400 });
    }
    if (!rucValidation.ok) {
      return NextResponse.json({ error: rucValidation.message || 'RUC invalido.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin'],
      'Tu rol no permite actualizar datos de la empresa.'
    );

    const companyRef = adminDb.collection('companies').doc(companyId);
    const companySnap = await companyRef.get();
    if (!companySnap.exists) {
      return NextResponse.json({ error: 'La empresa no existe.' }, { status: 404 });
    }

    await companyRef.update({
      name,
      legalName,
      ruc: rucValidation.value,
      country,
      currency,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: decoded.uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'UPDATE_COMPANY',
      module: 'Empresas',
      description: `Actualizo los datos generales de ${name}.`,
    });

    return NextResponse.json({ success: true, companyId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar la empresa.') },
      { status: 500 }
    );
  }
}
