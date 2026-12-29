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
    const [companySnap, firmaSnap, obligacionesSnap] = await Promise.all([
      companyRef.get(),
      companyRef.collection('config').doc('perfil_firma').get(),
      companyRef.collection('config').doc('obligaciones').get(),
    ]);
    const company = companySnap.data() ?? {};
    const firma = firmaSnap.exists ? firmaSnap.data() ?? {} : {};
    // El régimen se guarda en config/obligaciones (H-18).
    const regimen = obligacionesSnap.data() ?? {};

    return NextResponse.json({
      perfil: {
        ruc: clean(company.ruc || firma.ruc),
        contribuyente_rimpe: Boolean(regimen.contribuyente_rimpe),
        negocio_popular: Boolean(regimen.negocio_popular),
        agente_retencion: Boolean(regimen.agente_retencion),
        obligado_contabilidad: Boolean(regimen.obligado_contabilidad),
        empleador_rdep: Boolean(regimen.empleador_rdep),
        anexo_gastos_personales: Boolean(regimen.anexo_gastos_personales),
        rebefics: Boolean(regimen.rebefics),
        adi: Boolean(regimen.adi),
        declaracion_patrimonial: Boolean(regimen.declaracion_patrimonial),
        opr_ipt: Boolean(regimen.opr_ipt),
        ict: Boolean(regimen.ict),
        isd_anual: Boolean(regimen.isd_anual),
        proyeccion_gastos: Boolean(regimen.proyeccion_gastos),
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
