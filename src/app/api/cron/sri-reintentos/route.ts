import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { processSriRetryQueue } from '@/lib/sri-retry-queue';
import { runDailyCertificateCheck } from '@/lib/certificate-expiry';
import { runDailyPlanExpiryReminders } from '@/lib/plan-expiry-reminders';
import { runDailyTaxDeadlineReminders } from '@/lib/tax-deadline-reminders';
import { safeErrorMessage } from '@/lib/http-error';
import { purgeOldUsage } from '@/lib/usage-admin';
import { remindDueSoonTickets } from '@/lib/support-admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Tareas programadas del SRI:
 * - reintenta las facturas que el SRI dejó sin respuesta (cada llamada);
 * - avisa del vencimiento de la firma electrónica (una vez al día);
 * - avisa por correo del vencimiento del plan (una vez al día);
 * - borra la analítica de uso de hace más de 13 meses (acotado por llamada);
 * - avisa a soporte de los tickets sin respuesta a 30 minutos hábiles de vencer (cada llamada).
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
    // Un fallo en los avisos del plan no debe frenar la cola del SRI.
    let planes: Awaited<ReturnType<typeof runDailyPlanExpiryReminders>> | 'error' = null;
    try {
      planes = await runDailyPlanExpiryReminders();
      if (planes) console.info('Avisos de vencimiento del plan', JSON.stringify({ revisadas: planes.revisadas, enviados: planes.enviados, omitidos: planes.omitidos }));
    } catch (error) {
      planes = 'error';
      console.error('No se pudieron enviar los avisos de vencimiento del plan', error);
    }
    const tributos = await runDailyTaxDeadlineReminders().catch((error) => {
      console.error('No se pudieron enviar los avisos tributarios', error);
      return 'error' as const;
    });
    if (tributos && tributos !== 'error') console.info('Avisos tributarios', JSON.stringify(tributos));
    const usoBorrado = await purgeOldUsage().catch((error) => {
      console.error('No se pudo borrar la analítica de uso antigua', error);
      return 'error' as const;
    });
    const soportePorVencer = await remindDueSoonTickets().catch((error) => {
      console.error('No se pudieron revisar los tickets por vencer', error);
      return 'error' as const;
    });
    return NextResponse.json({
      ok: true,
      usoBorrado,
      tributos: tributos === 'error' ? 'error' : tributos ?? 'ya revisados hoy',
      soportePorVencer,
      procesadas: report.procesadas,
      resultados: report.resultados,
      firmas: firmas ? { revisadas: firmas.revisadas, avisos: firmas.avisos } : 'ya revisadas hoy',
      planes:
        planes === 'error'
          ? 'error'
          : planes
            ? { revisadas: planes.revisadas, enviados: planes.enviados, omitidos: planes.omitidos }
            : 'ya revisados hoy',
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
