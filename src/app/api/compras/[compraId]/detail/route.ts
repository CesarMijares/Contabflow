import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

type Params = { params: Promise<{ compraId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const { compraId } = await params;
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();

    if (!companyId || !compraId) {
      return NextResponse.json({ error: 'companyId y compraId son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar compras.');
    await requireCompanyPlan(companyId, 'basic', 'Compras', 'consultar compras');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const compraSnap = await companyRef.collection('compras').doc(compraId).get();

    if (!compraSnap.exists) {
      return NextResponse.json({ error: 'Compra no encontrada.' }, { status: 404 });
    }

    const [productosSnap, cuentasSnap, paymentsSnap] = await Promise.all([
      companyRef.collection('productos').get(),
      companyRef.collection('chart_of_accounts').get(),
      companyRef.collection('payments_payable').where('compraId', '==', compraId).get(),
    ]);

    const productos = productosSnap.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .sort((a: any, b: any) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));

    const cuentas = cuentasSnap.docs
      .map((item) => ({
        id: item.id,
        code: item.data().code ?? item.id,
        name: item.data().name ?? '',
        type: item.data().type ?? '',
        isActive: item.data().isActive !== false,
        acceptsEntries: item.data().acceptsEntries,
      }))
      .sort((a, b) => String(a.code).localeCompare(String(b.code), 'es'));

    const payments = paymentsSnap.docs
      .map((item) => ({ id: item.id, ...item.data() }))
      .sort((a: any, b: any) => {
        const aMillis = a.createdAt?.toMillis?.() ?? 0;
        const bMillis = b.createdAt?.toMillis?.() ?? 0;
        return bMillis - aMillis;
      });

    return NextResponse.json({
      compra: {
        id: compraSnap.id,
        ...compraSnap.data(),
      },
      productos,
      cuentas,
      payments,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar la compra.') },
      { status: 500 }
    );
  }
}
