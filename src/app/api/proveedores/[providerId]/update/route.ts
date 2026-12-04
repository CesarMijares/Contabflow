import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

type Params = { params: Promise<{ providerId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const { providerId } = await params;
    const body = await request.json();
    const companyId = clean(body.companyId);
    const nombre = clean(body.nombre);
    const ruc = clean(body.ruc);
    const email = clean(body.email);
    const tipoId = clean(body.tipoId) || 'ruc';
    const telefono = clean(body.telefono);
    const direccion = clean(body.direccion);
    const estado = clean(body.estado) || 'Activo';

    if (!companyId || !providerId || !nombre || !ruc || !email) {
      return NextResponse.json(
        { error: 'Empresa, proveedor, nombre, identificacion y email son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite actualizar proveedores.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Proveedores', 'actualizar proveedores');

    const providerRef = adminDb.collection('companies').doc(companyId).collection('proveedores').doc(providerId);
    const providerSnap = await providerRef.get();
    if (!providerSnap.exists) {
      return NextResponse.json({ error: 'Proveedor no encontrado.' }, { status: 404 });
    }

    await providerRef.update({
      nombre,
      tipoId,
      ruc,
      email,
      telefono,
      direccion,
      estado,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: decoded.uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'EDITAR',
      module: 'Proveedores',
      description: `Actualizo el proveedor ${nombre} (${ruc}).`,
    });

    return NextResponse.json({ success: true, providerId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo actualizar el proveedor.') },
      { status: 500 }
    );
  }
}
