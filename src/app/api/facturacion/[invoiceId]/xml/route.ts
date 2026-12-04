import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { HttpError, obtenerXmlAutorizado } from '@/lib/factura-autorizada';

type Params = { params: Promise<{ invoiceId: string }> };

/** Descarga el XML autorizado por el SRI (el que se entrega al cliente). */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { invoiceId } = await params;
    const { xml, numero, claveAcceso } = await obtenerXmlAutorizado(request, invoiceId);
    return new NextResponse(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="factura-${numero}-${claveAcceso}.xml"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const status = error instanceof HttpError ? error.status : 500;
    console.error('Error descargando XML autorizado:', (error as Error).message);
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo obtener el XML.') }, { status });
  }
}
