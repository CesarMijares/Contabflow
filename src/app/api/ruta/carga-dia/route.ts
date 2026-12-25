import { NextRequest, NextResponse } from 'next/server';
import { authorizeRuta, rutaFailure, rutaCarga, rutaCargaDia } from '@/lib/ruta-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { clean, fechaValida } from '@/lib/ruta';

export async function GET(request: NextRequest) {
  try {
    const actor = await authorizeRuta(request, request.nextUrl.searchParams.get('companyId'));
    return NextResponse.json({ success: true, ...(await rutaCargaDia(actor, fechaValida(request.nextUrl.searchParams.get('fecha')) || hoyEcuador(), clean(request.nextUrl.searchParams.get('uid')) || actor.uid)) });
  } catch (error) { return rutaFailure(error, 'No se pudo cargar la ruta.'); }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const actor = await authorizeRuta(request, body.companyId);
    return NextResponse.json({ success: true, ...(await rutaCarga(actor, body)) });
  } catch (error) { return rutaFailure(error, 'No se pudo registrar la carga del día.'); }
}
