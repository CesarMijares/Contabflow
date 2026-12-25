import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, HttpError, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { ubicacionDeCliente } from '@/lib/ubicaciones-admin';

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const nombre = clean(body.nombre);
    const ruc = clean(body.ruc);
    const email = clean(body.email);
    const tipoId = clean(body.tipoId) || 'ruc';
    const telefono = clean(body.telefono);
    const direccion = clean(body.direccion);

    if (!companyId || !nombre || !ruc) {
      return NextResponse.json(
        { error: 'Empresa, nombre e identificación son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite crear clientes.');
    await requireCompanyPlan(companyId, 'basic', 'Clientes', 'crear clientes');

    const ubicacion = await ubicacionDeCliente(companyId, body.ubicacion);

    const clientRef = await adminDb.collection('companies').doc(companyId).collection('clientes').add({
      nombre,
      tipoId,
      ruc,
      email,
      telefono,
      direccion,
      ubicacion,
      estado: 'Activo',
      createdAt: FieldValue.serverTimestamp(),
      createdBy: decoded.uid,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: decoded.uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Clientes',
      description: `Creo el cliente ${nombre} (${ruc}).`,
    });

    return NextResponse.json({ success: true, clientId: clientRef.id });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear el cliente.') },
      { status: 500 }
    );
  }
}
