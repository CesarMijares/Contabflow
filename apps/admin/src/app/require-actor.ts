import 'server-only';
import { redirect } from 'next/navigation';
import { getCurrentActor } from '@/lib/session';
import { can, type InternalPermission } from '@/lib/access';
import type { InternalActor } from '@/lib/internal-user';
export async function requireActor(permission: InternalPermission): Promise<{ actor: InternalActor; allowed: boolean }> {
  let actor = null;
  try { actor = await getCurrentActor(); } catch { actor = null; }
  if (!actor) redirect('/login');
  const current: InternalActor = actor;
  return { actor: current, allowed: can(current.role, permission) };
}
