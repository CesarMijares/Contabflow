import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

const officialFormMetadata: Record<
  string,
  {
    code: string;
    title: string;
    category: string;
    frequency: string;
  }
> = {
  f104a: { code: '104A', title: 'IVA Semestral', category: 'Declaraciones IVA', frequency: 'Semestral' },
  f103: { code: '103', title: 'Retenciones en la Fuente IR', category: 'Retenciones', frequency: 'Mensual' },
  f107: { code: '107', title: 'Comprobante 107', category: 'Retenciones', frequency: 'Anual' },
  f101: { code: '101', title: 'IR Sociedades', category: 'Impuesto a la Renta', frequency: 'Anual' },
  f102: { code: '102', title: 'IR Persona Natural Obligada', category: 'Impuesto a la Renta', frequency: 'Anual' },
  f102a: { code: '102A', title: 'IR Persona Natural No Obligada', category: 'Impuesto a la Renta', frequency: 'Anual' },
  f105: { code: '105', title: 'ICE', category: 'Otros Impuestos', frequency: 'Mensual' },
  f106: { code: '106', title: 'ISD', category: 'Otros Impuestos', frequency: 'Mensual' },
  f108: { code: '108', title: 'Patrimonio Persona Natural', category: 'Otros Impuestos', frequency: 'Anual' },
  rdep: { code: 'RDEP', title: 'Relación de Dependencia', category: 'Anexos', frequency: 'Anual' },
};

const cleanFormKey = (value: unknown) => String(value || '').trim().toLowerCase();

const sanitizeValues = (values: unknown) => {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return {};
  return Object.fromEntries(
    Object.entries(values as Record<string, unknown>).filter(([, value]) => {
      const type = typeof value;
      return value == null || type === 'string' || type === 'number' || type === 'boolean';
    })
  );
};

async function authorize(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  const token = authHeader.split('Bearer ')[1];
  const decoded = await adminAuth.verifyIdToken(token);
  const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
  const formKey = cleanFormKey(request.nextUrl.searchParams.get('formKey'));
  const metadata = officialFormMetadata[formKey];

  if (!companyId || !metadata) {
    throw new Error('Empresa y formulario oficial son obligatorios.');
  }

  await requireCompanyRole(
    companyId,
    decoded.uid,
    ['owner', 'admin', 'accountant', 'contador'],
    'Tu rol no permite gestionar formularios SRI.'
  );
  await requireCompanyPlan(companyId, 'pro', 'Centro de formularios SRI', 'gestionar hojas de trabajo SRI');

  return { companyId, formKey, metadata, uid: decoded.uid };
}

export async function GET(request: NextRequest) {
  try {
    const { companyId, formKey } = await authorize(request);
    const snap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('sri_forms')
      .doc(formKey)
      .get();

    if (!snap.exists) {
      return NextResponse.json({ success: true, exists: false, form: null });
    }

    const data = snap.data() ?? {};
    return NextResponse.json({
      success: true,
      exists: true,
      form: {
        id: snap.id,
        code: data.code ?? null,
        title: data.title ?? null,
        category: data.category ?? null,
        frequency: data.frequency ?? null,
        source: data.source ?? 'manual_workbench',
        values: sanitizeValues(data.values),
        updatedAt: data.updatedAt ?? null,
        updatedBy: data.updatedBy ?? null,
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo consultar el formulario SRI.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { companyId, formKey, metadata, uid } = await authorize(request);
    const body = await request.json();
    const values = sanitizeValues(body.values);

    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('sri_forms')
      .doc(formKey)
      .set(
        {
          ...metadata,
          source: 'manual_workbench',
          values,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: uid,
        },
        { merge: true }
      );

    return NextResponse.json({
      success: true,
      form: {
        id: formKey,
        ...metadata,
        source: 'manual_workbench',
        values,
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar el formulario SRI.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}
