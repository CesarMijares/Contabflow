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
      'Tu rol no permite consultar la configuracion fiscal.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Configuracion fiscal', 'consultar configuracion fiscal');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, firmaSnap, impuestosSnap, obligacionesSnap, facturacionFisicaSnap] =
      await Promise.all([
        companyRef.get(),
        companyRef.collection('config').doc('perfil_firma').get(),
        companyRef.collection('config').doc('impuestos').get(),
        companyRef.collection('config').doc('obligaciones').get(),
        companyRef.collection('config').doc('facturacion_fisica').get(),
      ]);

    const company = companySnap.exists ? companySnap.data() ?? {} : {};
    const { certificado_password: storedPassword, ...firma } = (firmaSnap.exists ? firmaSnap.data() ?? {} : {}) as Record<string, unknown>;

    return NextResponse.json({
      company: {
        name: clean(company.name),
        legalName: clean(company.legalName),
        ruc: clean(company.ruc),
      },
      firma: {
        ...firma,
        nombre_comercial: clean(firma.nombre_comercial) || clean(company.name),
        razon_social: clean(firma.razon_social) || clean(company.legalName) || clean(company.name),
        ruc: clean(firma.ruc) || clean(company.ruc),
        // Nunca se devuelve la contraseña al navegador: solo si ya está configurada.
        certificado_password_configurada: Boolean(storedPassword),
      },
      impuestos: impuestosSnap.exists ? impuestosSnap.data() ?? {} : null,
      obligaciones: obligacionesSnap.exists ? obligacionesSnap.data() ?? {} : null,
      facturacionFisica: facturacionFisicaSnap.exists ? facturacionFisicaSnap.data() ?? {} : null,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar la configuracion fiscal.') },
      { status: 500 }
    );
  }
}
