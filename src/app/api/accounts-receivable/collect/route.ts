import { NextRequest, NextResponse } from 'next/server';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { registerInvoiceCollection } from '@/lib/receivable-collection';

/** Registra un cobro de una factura (la lógica vive en src/lib/receivable-collection.ts). */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await requireActiveSession(request, decoded.uid);
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const facturaId = String(body.facturaId || '').trim();
    const amount = Number(body.amount);
    const date = String(body.date || '').trim();

    if (!companyId || !facturaId || !date || !(Math.round((amount || 0) * 100) > 0)) {
      return NextResponse.json({ error: 'companyId, facturaId, fecha y monto son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite registrar cobros a clientes.');
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Cobrar', 'registrar cobros');

    const result = await registerInvoiceCollection({
      companyId,
      facturaId,
      amount,
      date,
      method: String(body.method || '').trim(),
      cuentaId: String(body.cuentaId || '').trim(),
      reference: String(body.reference || '').trim(),
      uid: decoded.uid,
      userEmail: decoded.email || '',
      origen: 'manual',
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo registrar el cobro.') }, { status: 500 });
  }
}
