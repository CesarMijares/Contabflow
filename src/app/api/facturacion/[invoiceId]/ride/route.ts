import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { HttpError, obtenerXmlAutorizado } from '@/lib/factura-autorizada';
import { buildRidePdf, parseRide } from '@/lib/ride';

type Params = { params: Promise<{ invoiceId: string }> };

/** RIDE en PDF, generado a partir del XML autorizado por el SRI. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { invoiceId } = await params;
    const { xml, numero } = await obtenerXmlAutorizado(request, invoiceId);
    const pdf = await buildRidePdf(parseRide(xml));
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="RIDE-factura-${numero}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const status = error instanceof HttpError ? error.status : 500;
    console.error('Error generando RIDE:', (error as Error).message);
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo generar el RIDE.') }, { status });
  }
}
