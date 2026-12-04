import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const nombre = clean(body.nombre);
    const tipoId = clean(body.tipoId) || 'ruc';
    const ruc = clean(body.ruc);
    const email = clean(body.email);
    const telefono = clean(body.telefono);
    const direccion = clean(body.direccion);

    if (!companyId || !nombre || !ruc || !email) {
      return NextResponse.json(
        { error: 'Empresa, proveedor, identificacion y email son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite crear proveedores.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Proveedores', 'crear proveedores');

    const providerRef = adminDb.collection('companies').doc(companyId).collection('proveedores').doc();
    await providerRef.set({
      nombre,
      tipoId,
      ruc,
      email,
      telefono,
      direccion,
      estado: 'Activo',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: decoded.uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Proveedores',
      description: `Creo el proveedor ${nombre} (${ruc}).`,
    });

    return NextResponse.json({ success: true, providerId: providerRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear el proveedor.') },
      { status: 500 }
    );
  }
}
