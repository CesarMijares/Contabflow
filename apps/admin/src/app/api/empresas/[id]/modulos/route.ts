import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { writeAudit } from '@/lib/audit';
import { adminDb, serverTimestamp } from '@/lib/firebase-admin';
import { sanitizeModuleOverrides } from '@/lib/plan-matrix';

/**
 * Matriz del plan: encender/apagar módulos de una empresa
 * (companies/{id}.moduleOverrides). Solo billing:write (operaciones y
 * superadmin), con motivo opcional y bitácora interna. Encender un módulo
 * por encima del plan es una cortesía que solo nace aquí.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'billing:write')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'billing:write modulos', target: id }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede cambiar módulos (solo operaciones y superadmin).' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const moduleOverrides = sanitizeModuleOverrides(body.moduleOverrides);
  const reason = String(body.reason ?? '').trim().slice(0, 500);

  const ref = adminDb().collection('companies').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: 'Empresa no encontrada.' }, { status: 404 });

  await ref.update({ moduleOverrides, updatedAt: serverTimestamp() });

  const resumen = Object.entries(moduleOverrides)
    .map(([mod, on]) => `${mod}=${on ? 'on' : 'off'}`)
    .join(' ') || 'sin overrides';
  await writeAudit({
    request,
    action: 'plan_matrix_action',
    result: 'success',
    uid: actor.uid,
    email: actor.email,
    role: actor.role,
    reason: `modulos ${resumen}${reason ? ` motivo=${reason}` : ''}`,
    target: id,
  }).catch(() => undefined);

  return NextResponse.json({ ok: true, moduleOverrides });
}
