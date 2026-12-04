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

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar clientes.');
    await requireCompanyPlan(companyId, 'basic', 'Clientes', 'consultar clientes');

    const snap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('clientes')
      .orderBy('nombre')
      .get();

    return NextResponse.json({
      clientes: snap.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar los clientes.') },
      { status: 500 }
    );
  }
}
