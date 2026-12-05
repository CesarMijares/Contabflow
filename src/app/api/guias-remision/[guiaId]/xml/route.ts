import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { HttpError, obtenerXmlAutorizado } from '@/lib/factura-autorizada';

type Params = { params: Promise<{ guiaId: string }> };

/** Descarga el XML autorizado de la guía de remisión. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { guiaId } = await params;
    const { xml, numero, claveAcceso } = await obtenerXmlAutorizado(request, guiaId, 'guiasRemision');
    return new NextResponse(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="guia-remision-${numero}-${claveAcceso}.xml"`,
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
