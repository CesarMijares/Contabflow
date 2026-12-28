import { NextRequest, NextResponse } from 'next/server';
import { authorizeRuta, rutaAnularVenta, rutaFailure } from '@/lib/ruta-admin';

/**
 * POST /api/ruta/ventas/anular — reverso seguro («Deshacer») de una venta
 * de ruta ya sincronizada. Body: { companyId, operacion_uuid (UUID nuevo
 * de la anulación, idempotente), venta_uuid (UUID original), fecha? }.
 * Respuesta: { success, duplicada, anulada, ventaUuid, facturaId, numero,
 * total, pagado, saldo, metodo, monto }. Errores con code accionable:
 * VENTA_NO_ENCONTRADA, VENTA_YA_ANULADA, VENTA_CON_ABONOS,
 * VENTA_NO_ANULABLE, SIN_PERMISO.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const actor = await authorizeRuta(request, body.companyId);
    return NextResponse.json({ success: true, ...(await rutaAnularVenta(actor, body)) });
  } catch (error) { return rutaFailure(error, 'No se pudo anular la venta de ruta.'); }
}
