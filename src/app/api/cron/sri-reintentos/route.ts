import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { processSriRetryQueue } from '@/lib/sri-retry-queue';
import { runDailyCertificateCheck } from '@/lib/certificate-expiry';
import { safeErrorMessage } from '@/lib/http-error';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Tareas programadas del SRI:
 * - reintenta las facturas que el SRI dejó sin respuesta (cada llamada);
 * - avisa del vencimiento de la firma electrónica (una vez al día).
 * Lo llaman:
 * - Vercel Cron (una vez al día en el plan Hobby), que envía "Authorization: Bearer $CRON_SECRET";
 * - GitHub Actions cada 15 minutos (.github/workflows/sri-reintentos.yml) con el mismo secreto.
 * Sin CRON_SECRET configurado la ruta no hace nada (falla cerrada).
 */
function authorized(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const header = request.headers.get('authorization') ?? '';
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

async function handle(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const report = await processSriRetryQueue();
    console.info('SRI reintentos', JSON.stringify(report.resultados));
    const firmas = await runDailyCertificateCheck();
    if (firmas) console.info('Vencimiento de firmas', JSON.stringify({ revisadas: firmas.revisadas, avisos: firmas.avisos }));
    return NextResponse.json({
      ok: true,
      procesadas: report.procesadas,
      resultados: report.resultados,
      firmas: firmas ? { revisadas: firmas.revisadas, avisos: firmas.avisos } : 'ya revisadas hoy',
    });
  } catch (error) {
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo procesar la cola de reintentos del SRI.') },
      { status: 500 }
    );
  }
}

export const GET = handle;
export const POST = handle;
