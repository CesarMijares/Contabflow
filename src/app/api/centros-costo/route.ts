import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { usableCenter, validateCenterInput } from '@/lib/cost-centers';
import { loadCostCenters } from '@/lib/cost-centers-admin';

/** Catálogo de centros de costo y la opción de exigirlos (ítem 42). */

const clean = (value: unknown) => String(value ?? '').trim();

async function authorize(request: NextRequest, companyId: string, write: boolean) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(
    companyId,
    decoded.uid,
    ['owner', 'admin', 'accountant', 'contador'],
    write ? 'Tu rol no permite administrar centros de costo.' : 'Tu rol no permite consultar centros de costo.'
  );
  await requireCompanyPlan(companyId, 'basic', 'Centros de costo', write ? 'administrar centros de costo' : 'consultar centros de costo');
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

/**
 * Cuántas líneas usa cada centro. Ítem 47: conteo agregado por centro (1 lectura por cada 1.000
 * líneas contadas) en vez de leer todas las líneas de asientos de la empresa.
 */
async function usage(companyId: string, centerIds?: string[]) {
  const lines = adminDb.collection('companies').doc(companyId).collection('journal_lines');
  const ids = centerIds ?? (await loadCostCenters(companyId)).centers.map((c) => c.id);
  const counts = await Promise.all(ids.map(async (id) => [id, (await lines.where('centroCostoId', '==', id).count().get()).data().count] as const));
  return new Map(counts.filter(([, n]) => n > 0));
}

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await authorize(request, companyId, false);
    const { centers, required, defaults } = await loadCostCenters(companyId);
    const used = await usage(companyId, centers.map((c) => c.id));
    return NextResponse.json({
      required,
      defaults,
      centers: centers.map((c) => ({ ...c, lines: used.get(c.id) ?? 0 })).sort((a, b) => a.code.localeCompare(b.code)),
    });
  } catch (error: any) {
    return failure(error, 'No se pudieron cargar los centros de costo.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await authorize(request, companyId, true);
    const checked = validateCenterInput(body);
    if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    const { centers } = await loadCostCenters(companyId);
    if (centers.some((c) => c.code === checked.center.code)) {
      return NextResponse.json({ error: `Ya existe un centro con el código ${checked.center.code}.` }, { status: 409 });
    }
    const ref = adminDb.collection('companies').doc(companyId).collection('centros_costo').doc();
    await ref.set({ ...checked.center, createdBy: uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'centros-costo', description: `Creó el centro de costo ${checked.center.code} · ${checked.center.name}.` });
    return NextResponse.json({ success: true, id: ref.id });
  } catch (error: any) {
    return failure(error, 'No se pudo crear el centro de costo.');
  }
}

/** Cambia nombre o estado de un centro, o la opción `required` de la empresa. El código no cambia. */
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await authorize(request, companyId, true);
    const companyRef = adminDb.collection('companies').doc(companyId);

    // Centros por defecto en ventas y compras de gasto (ítem 65). '' = sin centro por defecto.
    if (body.defaults && typeof body.defaults === 'object' && !body.id) {
      const { centers } = await loadCostCenters(companyId);
      const pick = (value: unknown) => clean(value);
      const sales = pick(body.defaults.sales);
      const purchases = pick(body.defaults.purchases);
      for (const id of [sales, purchases]) {
        if (id && !usableCenter(centers, id)) return NextResponse.json({ error: 'El centro por defecto debe existir y estar activo.' }, { status: 400 });
      }
      await companyRef
        .collection('config')
        .doc('centros_costo')
        .set({ defaultSalesCenterId: sales, defaultPurchasesCenterId: purchases, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      const label = (id: string) => centers.find((c) => c.id === id)?.code ?? 'ninguno';
      await createAuditRecordAdmin({
        companyId,
        uid,
        action: 'update',
        module: 'centros-costo',
        description: `Centro por defecto: ventas ${label(sales)}, compras de gasto ${label(purchases)}.`,
      });
      return NextResponse.json({ success: true });
    }

    if (typeof body.required === 'boolean' && !body.id) {
      await companyRef.collection('config').doc('centros_costo').set({ required: body.required, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'centros-costo', description: `${body.required ? 'Exigió' : 'Dejó opcional'} el centro de costo en asientos manuales.` });
      return NextResponse.json({ success: true });
    }

    const id = clean(body.id);
    const { centers } = await loadCostCenters(companyId);
    const current = centers.find((c) => c.id === id);
    if (!current) return NextResponse.json({ error: 'El centro de costo no existe.' }, { status: 404 });
    const checked = validateCenterInput({ code: current.code, name: body.name ?? current.name, active: body.active ?? current.active });
    if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    await companyRef.collection('centros_costo').doc(id).update({ name: checked.center.name, active: checked.center.active, updatedAt: FieldValue.serverTimestamp() });
    await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'centros-costo', description: `Editó el centro de costo ${current.code}${checked.center.active ? '' : ' (inactivo)'}.` });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return failure(error, 'No se pudo editar el centro de costo.');
  }
}

/** Solo se borra si nunca se usó; si tiene movimientos, se desactiva. */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const id = clean(body.id);
    if (!companyId || !id) return NextResponse.json({ error: 'Empresa y centro obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId, true);
    const { centers } = await loadCostCenters(companyId);
    const current = centers.find((c) => c.id === id);
    if (!current) return NextResponse.json({ error: 'El centro de costo no existe.' }, { status: 404 });
    if ((await usage(companyId, [id])).get(id)) {
      return NextResponse.json({ error: `${current.code} tiene movimientos: desactívalo en lugar de borrarlo.` }, { status: 409 });
    }
    await adminDb.collection('companies').doc(companyId).collection('centros_costo').doc(id).delete();
    await createAuditRecordAdmin({ companyId, uid, action: 'delete', module: 'centros-costo', description: `Borró el centro de costo ${current.code} (sin movimientos).` });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return failure(error, 'No se pudo borrar el centro de costo.');
  }
}
