import { NextResponse } from 'next/server';
import { getCurrentActor } from '@/lib/session';
import { permissionsForRole } from '@/lib/access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const actor = await getCurrentActor();
    if (!actor) return NextResponse.json({ ok: false, code: 'NO_SESSION' }, { status: 401 });
    return NextResponse.json({
      ok: true,
      user: {
        uid: actor.uid,
        email: actor.email,
        role: actor.role,
        permissions: permissionsForRole(actor.role),
      },
    });
  } catch {
    return NextResponse.json({ ok: false, code: 'ACCESS_DENIED' }, { status: 403 });
  }
}
