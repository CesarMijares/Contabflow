import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { validateSriAction } from '@/lib/fase3';
import { requestSriReview, retrySriDoc } from '@/lib/sri-data';
import { writeAudit } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'sri:retry')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'sri:retry', target: companyId }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede ejecutar acciones SRI (solo operaciones y superadmin).' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateSriAction(body);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  try {
    const result = v.action === 'reintentar'
      ? await retrySriDoc(actor, companyId, v.collection, v.docId, v.reason)
      : await requestSriReview(actor, companyId, v.collection, v.docId, v.reason);
    await writeAudit({ request, action: 'sri_action', result: 'success', uid: actor.uid, email: actor.email, role: actor.role, reason: `${v.action} ${v.collection}/${v.docId} status=${result.status} motivo=${v.reason.slice(0, 200)}`, target: companyId }).catch(() => undefined);
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    await writeAudit({ request, action: 'sri_action', result: 'error', uid: actor.uid, email: actor.email, role: actor.role, reason: `${v.action} ${v.collection}/${v.docId}: ${String(e?.message || e).slice(0, 200)}`, target: companyId }).catch(() => undefined);
    return NextResponse.json({ error: e?.message || 'No se pudo aplicar la acción SRI.' }, { status: e?.status || 500 });
  }
}
