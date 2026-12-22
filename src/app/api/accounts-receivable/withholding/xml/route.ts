import { NextRequest, NextResponse } from 'next/server';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { parseWithholdingXml } from '@/lib/received-withholding';

/** Lee el XML de una retención recibida y devuelve los datos para el formulario. No guarda nada. */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await requireActiveSession(request, decoded.uid);
    const body = await request.json();
    const companyId = String(body.companyId || '').trim();
    const facturaId = String(body.facturaId || '').trim();
    const xml = String(body.xml || '');
    if (!companyId || !facturaId || !xml) return NextResponse.json({ error: 'companyId, facturaId y xml son obligatorios.' }, { status: 400 });
    if (xml.length > 1_000_000) return NextResponse.json({ error: 'El XML es demasiado grande.' }, { status: 400 });

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite registrar retenciones de clientes.');
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Cobrar', 'registrar retenciones recibidas');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [company, invoice] = await Promise.all([companyRef.get(), companyRef.collection('facturas').doc(facturaId).get()]);
    if (!invoice.exists) return NextResponse.json({ error: 'La factura no existe.' }, { status: 404 });
    const retencion = parseWithholdingXml(xml, {
      rucEmpresa: String(company.data()?.ruc || ''),
      rucCliente: String(invoice.data()?.clienteIdentificacion || ''),
      numeroFactura: String(invoice.data()?.numero || ''),
    });
    return NextResponse.json({ retencion });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo leer el XML.') }, { status: 500 });
  }
}
