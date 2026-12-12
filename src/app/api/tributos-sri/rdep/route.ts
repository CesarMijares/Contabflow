import { NextRequest, NextResponse } from 'next/server';
import { authorizeTaxForms, loadRdep, taxFormsFailure } from '@/lib/f103-rdep-admin';

/**
 * Anexo RDEP y Formulario 107 (ítem 44): totales del año por empleado desde los roles aprobados.
 * ?formato=xml descarga el XML del anexo (esquema RDEP 2023) o responde 422 con lo que falta.
 */

const clean = (v: unknown) => String(v ?? '').trim();

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const companyId = clean(sp.get('companyId'));
    const year = Number(sp.get('year'));
    if (!companyId || !Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    await authorizeTaxForms(request, companyId, 'ver el anexo RDEP');
    const { xmlTexto, ...data } = await loadRdep(companyId, year);
    if (sp.get('formato') === 'xml') {
      if (!xmlTexto) return NextResponse.json({ error: 'Corrige lo que falta antes de generar el XML.', errores: data.xml.errores }, { status: 422 });
      return new NextResponse(xmlTexto, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Disposition': `attachment; filename="RDEP_${data.empresa.ruc}_${year}.xml"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return NextResponse.json(data);
  } catch (error: any) {
    return taxFormsFailure(error, 'No se pudo calcular el anexo RDEP.');
  }
}
