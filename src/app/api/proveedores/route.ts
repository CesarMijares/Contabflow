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
      'Tu rol no permite consultar proveedores.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Proveedores', 'consultar proveedores');

    const snapshot = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('proveedores')
      .orderBy('nombre')
      .get();

    return NextResponse.json({
      proveedores: snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          nombre: clean(data.nombre),
          ruc: clean(data.ruc),
          email: clean(data.email),
          telefono: clean(data.telefono),
          estado: clean(data.estado) || 'Activo',
          tipoId: clean(data.tipoId) || 'ruc',
          direccion: clean(data.direccion),
        };
      }),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar los proveedores.') },
      { status: 500 }
    );
  }
}
