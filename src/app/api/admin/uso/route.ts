import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import { isAdminPanelUser } from '@/lib/admin-access';
import { requireActiveSession } from '@/lib/session-guard';
import { safeErrorMessage } from '@/lib/http-error';
import { loadUsageReport } from '@/lib/usage-admin';
import { PERIODS, SEGMENTS, usageCsv, type Segment } from '@/lib/usage';

/**
 * Analítica de uso (ítem 58, prototipo p58). Solo administradores de la plataforma
 * (correo en ADMIN_PANEL_EMAILS y verificado), con sesión activa: ve todas las empresas.
 * GET ?periodo=7|30|90&segmento=todas|piloto|prueba|pagando[&formato=csv]
 */

async function requirePlatformAdmin(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const user = await adminAuth.getUser(decoded.uid);
  // Falla cerrado: los permisos guardados en el perfil no bastan para ver datos de todas las empresas.
  if (!isAdminPanelUser(user)) throw Object.assign(new Error('Solo un administrador de la plataforma puede ver la analítica de uso.'), { status: 403 });
  await requireActiveSession(request, decoded.uid);
  return decoded.uid;
}

export async function GET(request: NextRequest) {
  try {
    await requirePlatformAdmin(request);
    const params = request.nextUrl.searchParams;
    const periodo = Number(params.get('periodo') || 30);
    const segmento = String(params.get('segmento') || 'todas') as Segment;
    if (!(PERIODS as readonly number[]).includes(periodo)) return NextResponse.json({ error: 'Periodo no válido (7, 30 o 90 días).' }, { status: 400 });
    if (!(SEGMENTS as readonly string[]).includes(segmento)) return NextResponse.json({ error: 'Segmento no válido.' }, { status: 400 });

    const report = await loadUsageReport(periodo, segmento);
    if (params.get('formato') === 'csv') {
      return new NextResponse(`﻿${usageCsv(report.filas)}`, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="uso-contabflow-${report.hoy}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return NextResponse.json(report, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    const status = Number(error?.status);
    if (status === 401 || status === 403) return NextResponse.json({ error: error.message }, { status });
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo cargar la analítica de uso.') }, { status: 500 });
  }
}
