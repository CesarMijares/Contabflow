import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

type Params = { params: Promise<{ providerId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { providerId } = await params;
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId || !providerId) {
      return NextResponse.json({ error: 'companyId y providerId son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar proveedores.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Proveedores', 'consultar proveedores');

    const providerRef = adminDb.collection('companies').doc(companyId).collection('proveedores').doc(providerId);
    const providerSnap = await providerRef.get();
    if (!providerSnap.exists) {
      return NextResponse.json({ error: 'Proveedor no encontrado.' }, { status: 404 });
    }

    return NextResponse.json({ proveedor: { id: providerSnap.id, ...providerSnap.data() } });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el proveedor.') },
      { status: 500 }
    );
  }
}
