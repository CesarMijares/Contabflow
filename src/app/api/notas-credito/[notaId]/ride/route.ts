import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { HttpError, obtenerXmlAutorizado } from '@/lib/factura-autorizada';
import { buildRidePdf, parseRide } from '@/lib/ride';
import { readCompanyLogo } from '@/lib/company-logo';
import { adminDb } from '@/lib/firebase-admin';

type Params = { params: Promise<{ notaId: string }> };

/** RIDE en PDF de la nota de crédito, generado a partir del XML autorizado por el SRI. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { notaId } = await params;
    const { xml, numero, companyId } = await obtenerXmlAutorizado(request, notaId, 'notasCredito');
    const firma = (await adminDb.collection('companies').doc(companyId).collection('config').doc('perfil_firma').get()).data();
    const logo = await readCompanyLogo(companyId, firma?.logo_pathname);
    const pdf = await buildRidePdf(parseRide(xml), { logo });
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="RIDE-nota-credito-${numero}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const status = error instanceof HttpError ? error.status : 500;
    console.error('Error generando RIDE de nota de crédito:', (error as Error).message);
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo generar el RIDE.') }, { status });
  }
}
