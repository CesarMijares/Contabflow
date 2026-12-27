import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, rawAdminAuth } from '@/lib/firebase-admin';
import { isPlanExpired } from '@/lib/billing';
import { HttpError } from '@/lib/http-error';

/**
 * Reglas de entrada a ContabFlow (se evalúan en cada inicio de sesión, correo o Google):
 * 1. Correo verificado (Google ya lo trae verificado; con contraseña hay que confirmar el enlace).
 * 2. El usuario existe en la base (users/{uid}) y está activo. Una cuenta de Google que nunca se
 *    registró se rechaza y se borra la cuenta vacía que Firebase crea sola al usar el popup.
 *    Con correo y contraseña la cuenta solo nace en el registro: si falta el perfil es que el registro
 *    se cortó (H-01), y se crea aquí para que la persona siga al asistente de alta.
 * 3. Si ya tiene empresas, al menos una membresía válida (se corrige la empresa activa si apunta
 *    a una sin acceso). Sin empresas = registro reciente → asistente de alta.
 * 4. Plan vencido o suscripción inactiva: dueño/admin entran solo a renovar; los demás no entran.
 */
export type LoginDecoded = {
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  firebase?: { sign_in_provider?: string };
};

export type LoginAccess = {
  mode: 'full' | 'onboarding' | 'renew';
  companyId: string | null;
  companyName: string | null;
  role: string | null;
};

const ORPHAN_MAX_AGE_MS = 15 * 60_000;
const INACTIVE_SUBSCRIPTIONS = new Set(['inactive', 'canceled', 'cancelled', 'suspended', 'past_due', 'unpaid']);
const clean = (v: unknown) => String(v ?? '').trim();

async function deleteOrphanGoogleAccount(uid: string) {
  try {
    const user = await rawAdminAuth.getUser(uid);
    const created = Date.parse(user.metadata?.creationTime || '');
    const onlyGoogle = (user.providerData || []).every((p: { providerId?: string }) => p.providerId === 'google.com');
    if (onlyGoogle && Number.isFinite(created) && Date.now() - created < ORPHAN_MAX_AGE_MS) {
      await rawAdminAuth.deleteUser(uid);
      return true;
    }
  } catch {
    // Si no se puede borrar, igual se niega el acceso.
  }
  return false;
}

/** Crea el perfil vacío de una cuenta nueva; si ya existe, no lo toca. */
export async function ensureUserProfile(input: { uid: string; email: string; name: string }) {
  const ref = adminDb.collection('users').doc(input.uid);
  await adminDb.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return;
    tx.set(ref, {
      id: input.uid,
      email: input.email,
      name: input.name || 'Usuario',
      companyIds: [],
      activeCompanyId: null,
      role: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      status: 'active',
    });
  });
}

export function companyNeedsRenewal(company: Record<string, any> | undefined) {
  if (!company) return false;
  if (isPlanExpired(company.planExpiresAt)) return true;
  return INACTIVE_SUBSCRIPTIONS.has(clean(company.subscriptionStatus).toLowerCase());
}

export async function evaluateLoginAccess(decoded: LoginDecoded): Promise<LoginAccess> {
  const provider = decoded.firebase?.sign_in_provider || 'password';

  if (decoded.email_verified !== true && process.env.EMAIL_VERIFICATION_ENFORCE !== 'false') {
    throw new HttpError(
      `Confirma tu correo ${decoded.email || ''} con el enlace que te enviamos y vuelve a iniciar sesión.`.replace('  ', ' '),
      403,
      'EMAIL_NOT_VERIFIED'
    );
  }

  const userRef = adminDb.collection('users').doc(decoded.uid);
  let userSnap = await userRef.get();
  if (!userSnap.exists && decoded.firebase?.sign_in_provider === 'password') {
    await ensureUserProfile({ uid: decoded.uid, email: clean(decoded.email), name: clean(decoded.name) });
    userSnap = await userRef.get();
  }
  if (!userSnap.exists) {
    if (provider === 'google.com') await deleteOrphanGoogleAccount(decoded.uid);
    throw new HttpError(
      'Este correo no está registrado en ContabFlow. Crea tu cuenta o pide a tu empresa que te invite.',
      403,
      'NOT_REGISTERED'
    );
  }

  const profile = userSnap.data() || {};
  if (clean(profile.status || 'active') !== 'active') {
    throw new HttpError('Tu usuario no está activo. Escribe a soporte.', 403, 'USER_INACTIVE');
  }

  const companyIds: string[] = Array.isArray(profile.companyIds) ? profile.companyIds.map(clean).filter(Boolean) : [];
  const active = clean(profile.activeCompanyId);
  if (active && !companyIds.includes(active)) companyIds.unshift(active);
  if (companyIds.length === 0) return { mode: 'onboarding', companyId: null, companyName: null, role: null };

  // Empresa activa primero; si no hay membresía ahí, la primera que sí la tenga.
  const ordered = [active, ...companyIds.filter((id) => id !== active)].filter(Boolean);
  for (const companyId of ordered) {
    const companyRef = adminDb.collection('companies').doc(companyId);
    const [memberSnap, companySnap] = await Promise.all([companyRef.collection('users').doc(decoded.uid).get(), companyRef.get()]);
    if (!memberSnap.exists || !companySnap.exists) continue;
    const memberStatus = clean(memberSnap.data()?.status).toLowerCase();
    if (['inactive', 'disabled', 'removed', 'suspended', 'revoked', 'invitado'].includes(memberStatus)) continue;

    const company = companySnap.data() || {};
    const role = clean(memberSnap.data()?.role).toLowerCase() || null;
    if (companyId !== active) await userRef.set({ activeCompanyId: companyId }, { merge: true });

    if (companyNeedsRenewal(company)) {
      if (role === 'owner' || role === 'admin') {
        return { mode: 'renew', companyId, companyName: clean(company.name) || null, role };
      }
      // Otra empresa con plan vigente puede darle acceso normal.
      continue;
    }
    return { mode: 'full', companyId, companyName: clean(company.name) || null, role };
  }

  // Ninguna empresa válida: decir por qué.
  const firstCompany = ordered[0] ? (await adminDb.collection('companies').doc(ordered[0]).get()).data() : undefined;
  if (firstCompany && companyNeedsRenewal(firstCompany)) {
    throw new HttpError(
      `El plan de ${clean(firstCompany.name) || 'tu empresa'} venció. Pide al dueño que lo renueve para volver a entrar.`,
      402,
      'PLAN_EXPIRED'
    );
  }
  throw new HttpError('Tu usuario no está asociado a una empresa activa.', 403, 'NO_COMPANY_ACCESS');
}
