import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

/**
 * Perfil fiscal mínimo para el calendario tributario: RUC y banderas que deciden
 * qué obligaciones aplican. Las fechas se calculan en el navegador con tax-calendar.
 */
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
      'Tu rol no permite consultar el calendario tributario.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Tributos SRI', 'consultar el calendario tributario');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, firmaSnap] = await Promise.all([
      companyRef.get(),
      companyRef.collection('config').doc('perfil_firma').get(),
    ]);
    const company = companySnap.data() ?? {};
    const firma = firmaSnap.exists ? firmaSnap.data() ?? {} : {};

    return NextResponse.json({
      perfil: {
        ruc: clean(company.ruc || firma.ruc),
        contribuyente_rimpe: Boolean(firma.contribuyente_rimpe),
        negocio_popular: Boolean(firma.negocio_popular),
        agente_retencion: Boolean(firma.agente_retencion),
        obligado_contabilidad: Boolean(firma.obligado_contabilidad),
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el calendario tributario.') },
      { status: 500 }
    );
  }
}
