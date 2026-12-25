import { NextRequest, NextResponse } from 'next/server';
import { authorizeRuta, rutaFailure, rutaDeudores } from '@/lib/ruta-admin';

export async function GET(request: NextRequest) {
  try {
    const actor = await authorizeRuta(request, request.nextUrl.searchParams.get('companyId'));
    return NextResponse.json({ success: true, ...(await rutaDeudores(actor)) });
  } catch (error) { return rutaFailure(error, 'No se pudo cargar la ruta.'); }
}
