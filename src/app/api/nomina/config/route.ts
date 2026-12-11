import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { authorizePayroll, httpError, payrollFailure } from '@/lib/payroll-http';
import { PAYROLL_PARAMS } from '@/lib/payroll';

/** Región del décimo cuarto y ajustes de parámetros de nómina por año (ítem 43). */

const clean = (v: unknown) => String(v ?? '').trim();
const PCT = ['personal', 'patronal', 'iece', 'secap', 'fondosReserva'] as const;

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await authorizePayroll(request, companyId, 'configurar la nómina');
    const update: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp(), updatedBy: uid };
    if (body.region !== undefined) {
      if (body.region !== 'sierra' && body.region !== 'costa') throw httpError(400, 'Región no válida.');
      update.region = body.region;
    }
    if (body.parametros && typeof body.parametros === 'object') {
      const parametros: Record<string, Record<string, unknown>> = {};
      for (const [y, raw] of Object.entries(body.parametros as Record<string, any>)) {
        const year = Number(y);
        if (!Number.isInteger(year) || year < 2025 || year > 2100) throw httpError(400, `Año no válido: ${y}.`);
        const p: Record<string, unknown> = {};
        for (const k of PCT) {
          if (raw?.[k] === undefined) continue;
          const v = Number(raw[k]);
          if (!Number.isFinite(v) || v < 0 || v > 30) throw httpError(400, `Porcentaje no válido en ${k}.`);
          p[k] = v;
        }
        for (const k of ['sbu', 'canasta'] as const) {
          if (raw?.[k] === undefined) continue;
          const v = Number(raw[k]);
          if (!Number.isFinite(v) || v <= 0 || v > 100000) throw httpError(400, `Valor no válido en ${k}.`);
          p[k] = v;
        }
        if (typeof raw?.decimosAportan === 'boolean') p.decimosAportan = raw.decimosAportan;
        parametros[String(year)] = p;
      }
      update.parametros = parametros;
    }
    await adminDb.collection('companies').doc(companyId).collection('config').doc('nomina').set(update, { merge: true });
    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'update',
      module: 'nomina',
      description: `Actualizó la configuración de nómina${update.region ? ` (región ${update.region})` : ''}.`,
    });
    return NextResponse.json({ success: true, oficiales: PAYROLL_PARAMS });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudo guardar la configuración.');
  }
}
