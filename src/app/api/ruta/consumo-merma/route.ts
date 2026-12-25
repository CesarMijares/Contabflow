import { NextRequest, NextResponse } from 'next/server';
import { authorizeRuta, rutaFailure, rutaConsumoMerma } from '@/lib/ruta-admin';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const actor = await authorizeRuta(request, body.companyId);
    return NextResponse.json({ success: true, ...(await rutaConsumoMerma(actor, body)) });
  } catch (error) { return rutaFailure(error, 'No se pudo registrar la operación de ruta.'); }
}
