import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getCurrentActor, assertSameOrigin } from '@/lib/session';
import { can } from '@/lib/access';
import { IMPERSONATION_MINUTES, validateReason } from '@/lib/fase3';
import { IMPERSONATION_COOKIE, endImpersonation, startImpersonation } from '@/lib/sri-data';
import { writeAudit } from '@/lib/audit';

/** Impersonación SOLO LECTURA: sesión de 30 min con motivo; nunca crea sesión del cliente. */
export async function POST(request: Request) {
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const companyId = String(body.companyId ?? '').trim();
  if (!can(actor.role, 'impersonacion:use')) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'impersonacion:use', target: companyId || null }).catch(() => undefined);
    return NextResponse.json({ error: 'Tu rol no puede usar la vista de soporte (solo lectura).' }, { status: 403 });
  }
  if (!companyId || companyId.includes('/')) return NextResponse.json({ error: 'Empresa no válida.' }, { status: 400 });
  const r = validateReason(body.reason);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  try {
    const result = await startImpersonation(actor, companyId, r.reason);
    (await cookies()).set(IMPERSONATION_COOKIE, result.sessionId, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
      path: '/', maxAge: IMPERSONATION_MINUTES * 60,
    });
    await writeAudit({ request, action: 'impersonation_start', result: 'success', uid: actor.uid, email: actor.email, role: actor.role, reason: r.reason.slice(0, 200), target: companyId }).catch(() => undefined);
    return NextResponse.json({ ok: true, redirect: `/empresas/${companyId}/ver-como-soporte`, expiresAt: result.expiresAt });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudo iniciar la vista de soporte.' }, { status: e?.status || 500 });
  }
}

export async function DELETE(request: Request) {
  let actor = null;
  try { assertSameOrigin(request); actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const jar = await cookies();
  const sessionId = jar.get(IMPERSONATION_COOKIE)?.value || '';
  const result = sessionId ? await endImpersonation(actor, sessionId) : { ended: false };
  jar.delete(IMPERSONATION_COOKIE);
  await writeAudit({ request, action: 'impersonation_end', result: 'success', uid: actor.uid, email: actor.email, role: actor.role, target: 'companyId' in result ? result.companyId : null }).catch(() => undefined);
  return NextResponse.json({ ok: true, ...result });
}
