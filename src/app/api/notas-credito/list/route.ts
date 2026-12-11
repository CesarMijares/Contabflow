import { NextRequest, NextResponse } from 'next/server';
import { pageByDate, parsePageParams } from '@/lib/paged-list';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

function serializeDate(value: any) {
  if (!value) return new Date().toISOString();
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }
  return new Date().toISOString();
}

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
      'Tu rol no permite consultar notas de credito.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Notas de credito', 'consultar notas de credito');

    // Ítem 48: notas por período (fechaEmision) en páginas de 50.
    const page = await pageByDate(
      adminDb.collection('companies').doc(companyId).collection('notasCredito'),
      'fechaEmision',
      parsePageParams(request.nextUrl.searchParams)
    );
    const snap = { docs: page.docs };

    const notas = snap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        numero: clean(data.numero),
        fecha: serializeDate(data.fecha),
        clienteNombre: clean(data.clienteNombre),
        concepto: clean(data.concepto),
        total: Number(data.total ?? 0),
        estado: clean(data.estado) || 'borrador',
        estadoSRI: clean(data.estadoSRI) || 'No enviado',
        facturaId: clean(data.facturaId) || null,
        facturaNumero: clean(data.docModificado?.numero || data.facturaRelacionada) || null,
        clienteEmail: clean(data.clienteEmail) || null,
        sriMensajes: Array.isArray(data.sriMensajes) ? data.sriMensajes.slice(0, 5).map(String) : [],
        sriProximoReintento:
          typeof data.sriReintento?.proximo?.toDate === 'function' ? data.sriReintento.proximo.toDate().toISOString() : null,
        correo: data.correo
          ? { estado: clean(data.correo.estado), destinatario: clean(data.correo.destinatario), detalle: clean(data.correo.detalle) || null }
          : null,
        accountingStatus: clean(data.accountingStatus) || null,
      };
    });

    return NextResponse.json({ notas, nextCursor: page.nextCursor });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las notas de credito.') },
      { status: 500 }
    );
  }
}
