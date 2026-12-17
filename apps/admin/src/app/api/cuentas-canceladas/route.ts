import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { adminDb } from '@/lib/firebase-admin';
import { validateDeletion } from '@/lib/cuentas';
import { DeletionError, deleteCancelledCompany, previewDeletion } from '@/lib/cuentas-data';
import { writeAudit } from '@/lib/audit';

/**
 * Cuentas canceladas (ítem 63). GET: vista previa con cuentas:view.
 * POST: borrado con cuentas:manage, motivo obligatorio y confirmación con
 * el RUC; queda en la bitácora encadenada (cuentas_delete). Nada se borra solo.
 */

const clean = (value: unknown) => String(value ?? '').trim();

async function actorOr401(request: Request) {
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  return actor;
}

export async function GET(request: Request) {
  const actor = await actorOr401(request);
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const companyId = clean(new URL(request.url).searchParams.get('companyId'));
  if (!can(actor.role, 'cuentas:view')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'cuentas:view', target: companyId || null }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede ver las cuentas canceladas.' }, { status: 403 });
  }
  if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
  try {
    const preview = await previewDeletion(companyId);
    if (!preview) return NextResponse.json({ error: 'La empresa no existe.' }, { status: 404 });
    return NextResponse.json({ preview });
  } catch {
    return NextResponse.json({ error: 'No se pudo cargar la vista previa.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const actor = await actorOr401(request);
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const companyId = clean(body.companyId);
  if (!can(actor.role, 'cuentas:manage')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'cuentas:manage', target: companyId || null }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede borrar cuentas (solo operaciones y superadmin).' }, { status: 403 });
  }
  if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
  try {
    const company = (await adminDb().collection('companies').doc(companyId).get()).data();
    if (!company) return NextResponse.json({ error: 'La empresa no existe o ya fue borrada.' }, { status: 404 });
    // Confirmación escrita: el RUC de la empresa (o su id si no tiene RUC).
    const expected = clean(company.ruc) || companyId;
    const v = validateDeletion(body, expected);
    if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
    const result = await deleteCancelledCompany(companyId, actor.uid);
    await writeAudit({
      request, action: 'cuentas_delete', result: 'success', uid: actor.uid, email: actor.email, role: actor.role,
      reason: `borrado docs=${result.docs} blobs=${result.blobs} tickets=${result.supportTickets} accesos=${result.usersDeleted} motivo=${v.reason.slice(0, 200)}`,
      target: companyId,
    }).catch(() => undefined);
    return NextResponse.json({ success: true, result });
  } catch (error: any) {
    await writeAudit({
      request, action: 'cuentas_delete', result: 'error', uid: actor.uid, email: actor.email, role: actor.role,
      reason: String(error?.message || error).slice(0, 200), target: companyId,
    }).catch(() => undefined);
    if (error instanceof DeletionError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'No se pudo borrar la cuenta.' }, { status: 500 });
  }
}
