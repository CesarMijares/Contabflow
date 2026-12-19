import { NextResponse } from 'next/server';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { isTicketPriority, isTicketStatus, clean } from '@/lib/fase1';
import { updateTicket } from '@/lib/data';
import { writeAudit } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  if (!can(actor.role, 'soporte:reply')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'soporte:reply', target: id }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede responder tickets.' }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const status = clean(body.status);
  const priority = clean(body.priority);
  if (!isTicketStatus(status)) return NextResponse.json({ error: 'Estado inválido.' }, { status: 400 });
  if (priority && !isTicketPriority(priority)) return NextResponse.json({ error: 'Prioridad inválida.' }, { status: 400 });
  if (['resolved', 'closed'].includes(status) && clean(body.solution).length < 8) {
    return NextResponse.json({ error: 'Documenta la solución antes de cerrar el ticket.' }, { status: 400 });
  }
  try {
    const result = await updateTicket(actor, id, { status, priority, publicMessage: clean(body.publicMessage), solution: clean(body.solution), internalNotes: clean(body.internalNotes) });
    await writeAudit({ request, action: clean(body.publicMessage) ? 'soporte_reply' : 'soporte_status', result: 'success', uid: actor.uid, email: actor.email, role: actor.role, reason: `status=${result.status} email=${result.email?.status || 'n/a'}`, target: id }).catch(() => undefined);
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudo actualizar el ticket.' }, { status: e?.status || 500 });
  }
}
