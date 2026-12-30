import { NextRequest, NextResponse } from 'next/server';
import { authorizeRuta, rutaApertura, rutaFailure } from '@/lib/ruta-admin';
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const actor = await authorizeRuta(request, body.companyId);
    return NextResponse.json({ success: true, ...(await rutaApertura(actor, body)) });
  } catch (error) { return rutaFailure(error, 'No se pudo aperturar el día.'); }
}
