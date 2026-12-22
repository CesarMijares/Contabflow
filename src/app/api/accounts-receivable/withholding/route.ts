import { NextRequest, NextResponse } from 'next/server';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { registerReceivedWithholding } from '@/lib/received-withholding-admin';

/** Registra la retención que un cliente hizo sobre una factura (H-25). */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await requireActiveSession(request, decoded.uid);
    const body = await request.json();
    const companyId = String(body.companyId || '').trim();
    const facturaId = String(body.facturaId || '').trim();
    if (!companyId || !facturaId) return NextResponse.json({ error: 'companyId y facturaId son obligatorios.' }, { status: 400 });

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite registrar retenciones de clientes.');
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Cobrar', 'registrar retenciones recibidas');

    const result = await registerReceivedWithholding({
      companyId,
      facturaId,
      numero: body.numero,
      fecha: body.fecha,
      autorizacion: body.autorizacion,
      lineas: body.lineas,
      uid: decoded.uid,
      userEmail: decoded.email || '',
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo registrar la retención.') }, { status: 500 });
  }
}
