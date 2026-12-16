import { NextResponse } from 'next/server';
import { collectAlerts } from '@/lib/alerts-data';
import { alertsDigestText, alertSummary } from '@/lib/fase4';
import { sendAlertsDigest } from '@/lib/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Resumen diario de alertas por correo (Fase 4). Ruta lista pero NO activada:
 * sin CRON_SECRET en el entorno responde 503 y no envía nada. Para activarla,
 * cargar CRON_SECRET en contabflow-admin y programar Vercel Cron (ver README).
 * Vercel Cron manda Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(request: Request) {
  const secret = String(process.env.CRON_SECRET || '').trim();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'Resumen de alertas no activado: falta CRON_SECRET.' }, { status: 503 });
  }
  const auth = request.headers.get('authorization') || '';
  const headerSecret = request.headers.get('x-cron-secret') || '';
  if (auth !== `Bearer ${secret}` && headerSecret !== secret) {
    return NextResponse.json({ ok: false, error: 'No autorizado.' }, { status: 401 });
  }
  const { alerts, degraded } = await collectAlerts();
  const dateLabel = new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil', day: '2-digit', month: 'short', year: 'numeric',
  }).format(new Date());
  const to = String(process.env.ALERTS_EMAIL || 'soporte@iatalenthub.com').trim();
  const summary = alertSummary(alerts);
  const result = await sendAlertsDigest({
    to,
    subject: `[ContabFlow] Alertas del equipo: ${summary.critica} críticas, ${summary.alta} altas (${dateLabel})`,
    text: alertsDigestText(alerts, dateLabel) + (degraded.length ? `\n\nFuentes que no respondieron: ${degraded.join(', ')}.` : ''),
    eventKey: new Date().toISOString().slice(0, 10),
  });
  return NextResponse.json({ ok: result.status !== 'error', alerts: summary, email: result, degraded });
}
