import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const year = Number(request.nextUrl.searchParams.get('year'));

    if (!companyId || !year || year < 2000) {
      return NextResponse.json({ error: 'Empresa y año fiscal son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar formularios SRI.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Formulario 102', 'consultar declaraciones guardadas');

    const formSnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('sri_forms')
      .doc(`102-${year}`)
      .get();

    if (!formSnap.exists) {
      return NextResponse.json({
        success: true,
        exists: false,
        declaration: null,
      });
    }

    const data = formSnap.data() ?? {};
    const isForm102 = String(data.formCode || '') === '102' && Number(data.periodYear) === year;

    return NextResponse.json({
      success: true,
      exists: isForm102,
      declaration: isForm102
        ? {
            id: formSnap.id,
            formCode: data.formCode,
            formName: data.formName ?? 'IR Persona Natural Obligada',
            periodYear: data.periodYear,
            periodLabel: data.periodLabel ?? String(year),
            status: data.status ?? 'generated',
            source: data.source ?? 'system',
            updatedAt: data.updatedAt ?? null,
            updatedBy: data.updatedBy ?? null,
            esValida: data.esValida ?? null,
          }
        : null,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo consultar la declaración 102.') },
      { status: 500 }
    );
  }
}
