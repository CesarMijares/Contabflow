import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, HttpError, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { ubicacionDeCliente } from '@/lib/ubicaciones-admin';

type Params = { params: Promise<{ clientId: string }> };

const clean = (value: unknown) => String(value ?? '').trim();

async function authorize(companyId: string, uid: string, action: string) {
  await requireCompanyRole(companyId, uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action} clientes.`);
  await requireCompanyPlan(companyId, 'basic', 'Clientes', `${action} clientes`);
}

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { clientId } = await params;
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId || !clientId) {
      return NextResponse.json({ error: 'companyId y clientId son obligatorios.' }, { status: 400 });
    }

    await authorize(companyId, decoded.uid, 'consultar');
    const clientRef = adminDb.collection('companies').doc(companyId).collection('clientes').doc(clientId);
    const clientSnap = await clientRef.get();
    if (!clientSnap.exists) return NextResponse.json({ error: 'Cliente no encontrado.' }, { status: 404 });

    return NextResponse.json({ cliente: { id: clientSnap.id, ...clientSnap.data() } });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo cargar el cliente.') }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { clientId } = await params;
    const body = await request.json();
    const companyId = clean(body.companyId);
    const nombre = clean(body.nombre);
    const ruc = clean(body.ruc);
    const email = clean(body.email);
    const tipoId = clean(body.tipoId) || 'ruc';
    const telefono = clean(body.telefono);
    const direccion = clean(body.direccion);
    const estado = clean(body.estado) || 'Activo';

    if (!companyId || !clientId || !nombre || !ruc) {
      return NextResponse.json({ error: 'Campos obligatorios incompletos.' }, { status: 400 });
    }

    await authorize(companyId, decoded.uid, 'actualizar');
    const clientRef = adminDb.collection('companies').doc(companyId).collection('clientes').doc(clientId);
    const clientSnap = await clientRef.get();
    if (!clientSnap.exists) return NextResponse.json({ error: 'Cliente no encontrado.' }, { status: 404 });

    // Sin el campo, la ubicación no cambia; con null, se quita.
    const cambio = body.ubicacion === undefined ? {} : { ubicacion: await ubicacionDeCliente(companyId, body.ubicacion) };
    await clientRef.update({
      ...cambio,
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
      module: 'Clientes',
      description: `Actualizo el cliente ${nombre} (${ruc}).`,
    });

    return NextResponse.json({ success: true, clientId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo actualizar el cliente.') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { clientId } = await params;
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId || !clientId) {
      return NextResponse.json({ error: 'companyId y clientId son obligatorios.' }, { status: 400 });
    }

    await authorize(companyId, decoded.uid, 'eliminar');
    const clientRef = adminDb.collection('companies').doc(companyId).collection('clientes').doc(clientId);
    const clientSnap = await clientRef.get();
    if (!clientSnap.exists) return NextResponse.json({ error: 'Cliente no encontrado.' }, { status: 404 });
    const client = clientSnap.data() || {};

    await clientRef.delete();
    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'ELIMINAR',
      module: 'Clientes',
      description: `Elimino el cliente ${client.nombre || clientId} (${client.ruc || ''}).`,
    });

    return NextResponse.json({ success: true, clientId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo eliminar el cliente.') }, { status: 500 });
  }
}
