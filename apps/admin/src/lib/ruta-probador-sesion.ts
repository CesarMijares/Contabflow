/**
 * Sesión de ContabFlow para el probador de aceptación de la API de ruta.
 *
 * La API principal exige, además del Bearer Firebase, una sesión activa
 * registrada: cabecera `x-contabflow-session-id` apuntando a
 * `users/{uid}/sessions/{id}` con status active, lastSeenAt de hace ≤7 días
 * (src/lib/session-guard.ts) y MFA verificado en esa sesión hace ≤12 h
 * (src/lib/mfa-guard.ts). El ID token por custom token no trae sesión, así
 * que el probador fallaba con 401 «Sesion activa obligatoria.».
 *
 * Corrección acotada, sin tocar la autenticación general:
 * 1. Reutilizar una sesión ya activa y con MFA verificado del propio
 *    superadmin (la de su login normal en ContabFlow), sin modificarla.
 * 2. Si no hay ninguna, crear una sesión efímera marcada como del probador.
 *    Solo puede hacerlo el servidor del admin tras la sesión interna del
 *    superadmin, que ya exigió TOTP/código de recuperación al entrar
 *    (authorizeLogin); el ID es aleatorio, vive solo en memoria del servidor
 *    durante la prueba y se revoca al terminar, pase lo que pase.
 */

export const SESION_MAX_INACTIVIDAD_MS = 7 * 24 * 60 * 60 * 1000;
export const MFA_SESION_MAX_MS = 12 * 60 * 60 * 1000;

export type SesionRegistrada = {
  id: string;
  status?: unknown;
  lastSeenAt?: unknown;
  mfaVerifiedAt?: unknown;
};

function aMillis(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  const v = value as { toMillis?: () => number; toDate?: () => Date };
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.toDate === 'function') return v.toDate().getTime();
  if (typeof value === 'string') {
    const t = new Date(value).getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

/** ¿Esta sesión pasaría session-guard + mfa-guard de la API principal ahora? */
export function sesionSirveParaApi(sesion: SesionRegistrada, ahoraMs: number): boolean {
  const status = String(sesion.status ?? '').trim() || 'active';
  if (status !== 'active') return false;
  const lastSeenAt = aMillis(sesion.lastSeenAt);
  if (!lastSeenAt || ahoraMs - lastSeenAt > SESION_MAX_INACTIVIDAD_MS) return false;
  const mfaVerifiedAt = aMillis(sesion.mfaVerifiedAt);
  if (!mfaVerifiedAt || ahoraMs - mfaVerifiedAt > MFA_SESION_MAX_MS) return false;
  return true;
}

/** La sesión reutilizable más reciente del actor, o null si toca crear la efímera. */
export function elegirSesionReutilizable(
  sesiones: SesionRegistrada[],
  ahoraMs: number,
): string | null {
  const validas = sesiones
    .filter((s) => s.id && sesionSirveParaApi(s, ahoraMs))
    .sort((a, b) => aMillis(b.lastSeenAt) - aMillis(a.lastSeenAt));
  return validas[0]?.id ?? null;
}

/** Cabeceras de cada llamada del probador: Bearer + sesión activa registrada. */
export function cabecerasProbador(
  idToken: string,
  sessionId: string,
  conCuerpo: boolean,
): Record<string, string> {
  return {
    Authorization: `Bearer ${idToken}`,
    'x-contabflow-session-id': sessionId,
    ...(conCuerpo ? { 'Content-Type': 'application/json' } : {}),
  };
}

/**
 * Documento de la sesión efímera. mfaVerifiedAt se marca porque el actor ya
 * verificó su segundo factor para abrir la sesión interna del admin; sin esa
 * sesión interna (superadmin, ruta:view, empresa PRUEBA) este documento no
 * se crea nunca.
 */
export function documentoSesionEfimera(uid: string, ahora: Date): Record<string, unknown> {
  return {
    uid,
    status: 'active',
    source: 'admin-ruta-probador',
    device: { type: 'desktop', os: 'Servidor admin', browser: 'Probador Ruta Mayorista', userAgent: 'admin-ruta-probador' },
    displayLocation: 'Panel interno · probador de aceptación',
    firstSeenAt: ahora,
    createdAt: ahora,
    lastSeenAt: ahora,
    mfaVerifiedAt: ahora,
    updatedAt: ahora,
  };
}

/** Revocación de la sesión efímera al terminar la prueba. */
export function documentoRevocacionProbador(ahora: Date): Record<string, unknown> {
  return {
    status: 'revoked',
    revokedReason: 'ruta_probador_finalizado',
    revokedAt: ahora,
    updatedAt: ahora,
  };
}
