import { NextResponse } from 'next/server';
import { getCurrentActor } from '@/lib/session';
import { can } from '@/lib/access';
import { loadUsageReport } from '@/lib/uso-data';
import { PERIODS, SEGMENTS, usageCsv, type Segment } from '@/lib/uso';
import { writeAudit } from '@/lib/audit';

/** CSV de la analítica de uso (mismo formato que el panel viejo /admin/uso). */
export async function GET(request: Request) {
  let actor = null;
  try { actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'uso:view')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'uso:view', target: 'uso-csv' }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede ver la analítica de uso.' }, { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  const periodo = Number(params.get('periodo') || 30);
  const segmento = String(params.get('segmento') || 'todas') as Segment;
  if (!(PERIODS as readonly number[]).includes(periodo)) return NextResponse.json({ error: 'Periodo no válido (7, 30 o 90 días).' }, { status: 400 });
  if (!(SEGMENTS as readonly string[]).includes(segmento)) return NextResponse.json({ error: 'Segmento no válido.' }, { status: 400 });
  try {
    const report = await loadUsageReport(periodo, segmento);
    await writeAudit({ request, action: 'uso_view', result: 'success', uid: actor.uid, email: actor.email, role: actor.role, reason: `csv periodo=${periodo} segmento=${segmento} filas=${report.filas.length}`, target: 'uso-csv' }).catch(() => undefined);
    return new NextResponse(`﻿${usageCsv(report.filas)}`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="uso-contabflow-${report.hoy}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'No se pudo cargar la analítica de uso.' }, { status: 500 });
  }
}
