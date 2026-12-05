import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isValidEmail } from '@/lib/email';
import { sendDocumentEmail } from '@/lib/invoice-email';

type Params = { params: Promise<{ liquidacionId: string }> };

/** Envía (o reenvía) por correo el RIDE y el XML autorizado de una liquidación de compra. */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const { liquidacionId } = await params;
    const body = await request.json().catch(() => ({}));
    const companyId = String(body.companyId || '').trim();
    const to = String(body.to || '').trim();
    if (!companyId || !liquidacionId) {
      return NextResponse.json({ error: 'Empresa y liquidación son obligatorias.' }, { status: 400 });
    }
    if (to && !isValidEmail(to)) {
      return NextResponse.json({ error: 'El correo indicado no es válido.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite enviar liquidaciones de compra.');
    await requireCompanyPlan(companyId, 'basic', 'Liquidaciones de compra', 'enviar liquidaciones de compra por correo');
    await enforceRateLimit('invoiceEmail', decoded.uid);

    const result = await sendDocumentEmail(companyId, 'liquidacionesCompra', liquidacionId, { force: true, to: to || undefined, uid: decoded.uid });
    if (result.status === 'sent') return NextResponse.json({ success: true, id: result.id });
    if (result.status === 'error') {
      console.warn('Correo de liquidación de compra rechazado:', result.error);
      return NextResponse.json({ error: `El proveedor de correo no aceptó el envío. ${result.error}` }, { status: 502 });
    }
    return NextResponse.json({ error: result.reason }, { status: 400 });
  } catch (error) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo enviar la liquidación de compra por correo.') }, { status: 500 });
  }
}
