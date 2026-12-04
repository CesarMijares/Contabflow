import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ providerId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { providerId } = await params;
    const body = await request.json();
    const companyId = clean(body.companyId);

    if (!companyId || !providerId) {
      return NextResponse.json({ error: 'Empresa y proveedor son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite eliminar proveedores.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Proveedores', 'eliminar proveedores');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const providerRef = companyRef.collection('proveedores').doc(providerId);
    const [providerSnap, comprasSnap] = await Promise.all([
      providerRef.get(),
      companyRef.collection('compras').where('proveedorId', '==', providerId).limit(1).get(),
    ]);

    if (!providerSnap.exists) {
      return NextResponse.json({ error: 'Proveedor no encontrado.' }, { status: 404 });
    }

    if (!comprasSnap.empty) {
      return NextResponse.json(
        { error: 'No se puede eliminar un proveedor con compras registradas.' },
        { status: 409 }
      );
    }

    const provider = providerSnap.data() || {};
    await providerRef.delete();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Proveedores',
      description: `Elimino el proveedor ${clean(provider.nombre) || providerId}.`,
    });

    return NextResponse.json({ success: true, providerId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo eliminar el proveedor.') },
      { status: 500 }
    );
  }
}
