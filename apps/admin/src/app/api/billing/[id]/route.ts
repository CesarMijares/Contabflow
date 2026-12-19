import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { validateBillingAction } from '@/lib/fase2';
import { applyBillingAction } from '@/lib/billing-data';
import { writeAudit } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'billing:write')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'billing:write', target: id }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede gestionar billing (solo operaciones y superadmin).' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateBillingAction(body);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  try {
    const result = await applyBillingAction(actor, id, v);
    await writeAudit({ request, action: 'billing_action', result: 'success', uid: actor.uid, email: actor.email, role: actor.role, reason: `${v.action} status=${result.status} motivo=${v.reason.slice(0, 200)}`, target: id }).catch(() => undefined);
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudo aplicar la acción de billing.' }, { status: e?.status || 500 });
  }
}
