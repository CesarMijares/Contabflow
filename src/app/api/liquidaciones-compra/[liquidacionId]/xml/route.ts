import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { HttpError, obtenerXmlAutorizado } from '@/lib/factura-autorizada';

type Params = { params: Promise<{ liquidacionId: string }> };

/** Descarga el XML autorizado de la liquidación de compra. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { liquidacionId } = await params;
    const { xml, numero, claveAcceso } = await obtenerXmlAutorizado(request, liquidacionId, 'liquidacionesCompra');
    return new NextResponse(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="liquidacion-compra-${numero}-${claveAcceso}.xml"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    const status = error instanceof HttpError ? error.status : 500;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo obtener el XML.') }, { status });
  }
}
