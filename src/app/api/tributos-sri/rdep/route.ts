import { NextRequest, NextResponse } from 'next/server';
import { authorizeTaxForms, loadRdep, taxFormsFailure } from '@/lib/f103-rdep-admin';

/** Anexo RDEP y Formulario 107 (ítem 44): totales del año por empleado desde los roles aprobados. */

const clean = (v: unknown) => String(v ?? '').trim();

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const companyId = clean(sp.get('companyId'));
    const year = Number(sp.get('year'));
    if (!companyId || !Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    await authorizeTaxForms(request, companyId, 'ver el anexo RDEP');
    return NextResponse.json(await loadRdep(companyId, year));
  } catch (error: any) {
    return taxFormsFailure(error, 'No se pudo calcular el anexo RDEP.');
  }
}
