import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { validateLegalAction } from '@/lib/legal';
import { createAddendum, generateContract, manualAccept, sendLegalDoc, voidLegalDoc } from '@/lib/legal-data';
import { writeAudit } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'legal:manage')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'legal:manage', target: companyId }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede gestionar Legal (solo operaciones y superadmin).' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateLegalAction(body);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  try {
    const result =
      v.action === 'generate' ? await generateContract(actor, companyId)
      : v.action === 'addendum' ? await createAddendum(actor, companyId, v)
      : v.action === 'send' ? await sendLegalDoc(actor, companyId, v.contractId, v.email)
      : v.action === 'manual_accept' ? await manualAccept(actor, companyId, v.contractId, v)
      : await voidLegalDoc(actor, companyId, v.contractId, v.reason);
    await writeAudit({ request, action: 'legal_action', result: 'success', uid: actor.uid, email: actor.email, role: actor.role, reason: `${v.action} ${result.summary.slice(0, 220)}`, target: companyId }).catch(() => undefined);
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudo aplicar la acción legal.' }, { status: e?.status || 500 });
  }
}
