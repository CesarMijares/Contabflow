import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { HttpError, obtenerXmlAutorizado } from '@/lib/factura-autorizada';

type Params = { params: Promise<{ retencionId: string }> };

/** Descarga el XML autorizado de la retención. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { retencionId } = await params;
    const { xml, numero, claveAcceso } = await obtenerXmlAutorizado(request, retencionId, 'retenciones');
    return new NextResponse(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="retencion-${numero}-${claveAcceso}.xml"`,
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
