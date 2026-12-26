import 'server-only';
import { randomUUID } from 'node:crypto';
import { adminAuth, adminDb } from './firebase-admin';
import type { FetchApi } from './ruta-probador';
import {
  cabecerasProbador, documentoRevocacionProbador, documentoSesionEfimera,
  elegirSesionReutilizable,
} from './ruta-probador-sesion';

/**
 * Llamada a la API principal de ruta autenticada como el propio superadmin
 * que pulsa el botón en el panel (probador de aceptación y sembrador demo).
 *
 * Custom token Firebase para su uid (Admin SDK) canjeado por ID token en
 * Identity Toolkit con la API key pública ya configurada. El token nunca se
 * devuelve ni se registra. No es impersonación de terceros: es el superadmin
 * ejecutando la acción que él mismo ordenó, y queda en internal_audit_logs.
 */
async function idTokenDelActor(uid: string): Promise<string> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) throw new Error('Falta NEXT_PUBLIC_FIREBASE_API_KEY en el servidor del admin.');
  const customToken = await adminAuth().createCustomToken(uid);
  const r = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      signal: AbortSignal.timeout(30_000),
    },
  );
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.idToken) {
    throw new Error(`No se pudo canjear el token de sesión (Identity Toolkit HTTP ${r.status}).`);
  }
  return String(data.idToken);
}

/**
 * Sesión activa registrada que la API principal exige además del Bearer
 * (x-contabflow-session-id → users/{uid}/sessions/{id} activa y con MFA
 * verificado). Reutiliza la del login normal del propio superadmin si sirve;
 * si no, crea una efímera marcada —la sesión interna del admin ya exigió su
 * segundo factor— que se revoca al terminar.
 */
async function sesionParaActor(uid: string): Promise<{ sessionId: string; efimera: boolean }> {
  const sesionesRef = adminDb().collection('users').doc(uid).collection('sessions');
  const snap = await sesionesRef.get();
  const reutilizable = elegirSesionReutilizable(
    snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })),
    Date.now(),
  );
  if (reutilizable) return { sessionId: reutilizable, efimera: false };
  const sessionId = `ruta-probador-${randomUUID()}`;
  await sesionesRef.doc(sessionId).set(documentoSesionEfimera(uid, new Date()));
  return { sessionId, efimera: true };
}

/** Ejecuta `fn` con un FetchApi autenticado como el actor; revoca la sesión efímera. */
export async function conApiRutaDelActor<T>(
  uid: string,
  fn: (fetchApi: FetchApi, sesion: { efimera: boolean }) => Promise<T>,
): Promise<T> {
  const idToken = await idTokenDelActor(uid);
  const sesion = await sesionParaActor(uid);
  const base = String(process.env.APP_URL || 'https://contabflow.vercel.app').replace(/\/$/, '');
  const fetchApi: FetchApi = async (method, path, payload) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: cabecerasProbador(idToken, sesion.sessionId, Boolean(payload)),
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  try {
    return await fn(fetchApi, sesion);
  } finally {
    // La sesión efímera no sobrevive a la acción, salga bien o mal.
    if (sesion.efimera) {
      await adminDb().collection('users').doc(uid).collection('sessions')
        .doc(sesion.sessionId)
        .set(documentoRevocacionProbador(new Date()), { merge: true })
        .catch(() => undefined);
    }
  }
}
