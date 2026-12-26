import { NextRequest, NextResponse } from 'next/server';
import { authorizeRuta, rutaFailure, rutaGuardarQrDeuna } from '@/lib/ruta-admin';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const actor = await authorizeRuta(request, body.companyId);
    return NextResponse.json({ success: true, ...(await rutaGuardarQrDeuna(actor, body)) });
  } catch (error) { return rutaFailure(error, 'No se pudo guardar el QR de Deuna.'); }
}
