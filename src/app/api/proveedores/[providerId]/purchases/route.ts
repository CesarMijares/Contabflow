import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { purchaseBalanceCents } from '@/lib/withholding';

type Params = { params: Promise<{ providerId: string }> };

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const balance = (purchase: any) => {
  if (purchase.saldoPendiente != null) return Math.max(numberValue(purchase.saldoPendiente), 0);
  return purchaseBalanceCents(purchase) / 100;
};

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const { providerId } = await params;
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();

    if (!companyId || !providerId) {
      return NextResponse.json(
        { error: 'companyId y providerId son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar compras de proveedores.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Proveedores', 'consultar compras de proveedores');

    const comprasSnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('compras')
      .where('proveedorId', '==', providerId)
      .get();

    const compras = comprasSnap.docs
      .sort((a, b) => {
        const aMillis = a.data().createdAt?.toMillis?.() ?? 0;
        const bMillis = b.data().createdAt?.toMillis?.() ?? 0;
        return bMillis - aMillis;
      })
      .map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          fecha: data.fecha,
          numeroDocumento: data.numeroDocumento,
          total: data.total,
          pagosTotal: data.pagosTotal,
          saldoPendiente: data.saldoPendiente,
          estado: data.estado,
          journalEntryId: data.journalEntryId,
          items: data.items ?? [],
        };
      });

    const totals = compras.reduce(
      (summary, compra) => ({
        count: summary.count + 1,
        totalComprado: summary.totalComprado + numberValue(compra.total),
        totalPagado: summary.totalPagado + numberValue(compra.pagosTotal),
        saldoPendiente: summary.saldoPendiente + balance(compra),
      }),
      { count: 0, totalComprado: 0, totalPagado: 0, saldoPendiente: 0 }
    );

    return NextResponse.json({ compras, totals });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las compras del proveedor.') },
      { status: 500 }
    );
  }
}
