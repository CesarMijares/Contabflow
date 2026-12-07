import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';

/**
 * Envía un error de prueba a Sentry para comprobar la configuración después de desplegar.
 * Protegida con CRON_SECRET (misma regla que el cron del SRI): sin el secreto responde 401.
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<dominio>/api/cron/sentry-prueba
 */
function authorized(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get('authorization') ?? '');
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const client = Sentry.getClient();
  if (!client?.getOptions().enabled) {
    return NextResponse.json(
      { ok: false, error: 'Sentry está apagado: falta SENTRY_DSN o NEXT_PUBLIC_SENTRY_DSN, o es un entorno de desarrollo.' },
      { status: 503 }
    );
  }
  const eventId = Sentry.captureException(new Error(`Prueba de Sentry desde ContabFlow (${new Date().toISOString()})`));
  const enviado = await Sentry.flush(5000);
  return NextResponse.json({ ok: enviado, eventId, entorno: client.getOptions().environment });
}
