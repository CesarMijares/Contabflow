import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar modulos tributarios.'
    );
    await requireCompanyPlan(companyId, 'pro', 'Tributos SRI', 'consultar modulos tributarios', 'tributos_sri');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [accountsSnap, impuestosSnap] = await Promise.all([
      companyRef.collection('chart_of_accounts').orderBy('code').get(),
      companyRef.collection('config').doc('impuestos').get(),
    ]);

    return NextResponse.json({
      accounts: accountsSnap.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          code: clean(data.code) || docSnap.id,
          name: clean(data.name),
          type: clean(data.type),
          isActive: data.isActive !== false,
          acceptsEntries: data.acceptsEntries,
          parentId: clean(data.parentId) || null,
        };
      }),
      impuestosConfig: impuestosSnap.exists ? impuestosSnap.data() : null,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el modulo tributario.') },
      { status: 500 }
    );
  }
}
