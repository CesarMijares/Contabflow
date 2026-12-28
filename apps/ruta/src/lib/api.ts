import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import type { ResultadoEnvio } from './cola';
import type { Bootstrap, Empresa, OperacionCola } from './tipos';

/**
 * Cliente de la API de ContabFlow para la PWA.
 *
 * La API exige Bearer Firebase + cabecera `x-contabflow-session-id` de una
 * sesión activa registrada (session-guard) y, según el rol, MFA verificado
 * en esa sesión (mfa-guard). Aquí se reutiliza el mismo mecanismo de la app
 * principal: sessionId propio en localStorage + heartbeat a
 * /api/security/sessions tras entrar, y código de dos pasos contra
 * /api/security/mfa cuando el servidor responde MFA_REQUIRED.
 */

const API_URL = (process.env.NEXT_PUBLIC_CONTABFLOW_API_URL || 'https://contabflow.vercel.app').replace(/\/$/, '');
const SESSION_KEY = 'ruta-mayorista:session-id';
const COMPANY_KEY = 'ruta-mayorista:company-id';

export function firebaseAuth() {
  const app = getApps().length
    ? getApp()
    : initializeApp({
        apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
        authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
        storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
        appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
      });
  return getAuth(app);
}

export function observarSesion(cb: (user: User | null) => void): () => void {
  const auth = firebaseAuth();
  void setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  return onAuthStateChanged(auth, cb);
}

export async function entrarCorreo(correo: string, clave: string): Promise<User> {
  const auth = firebaseAuth();
  await setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  const cred = await signInWithEmailAndPassword(auth, correo.trim(), clave);
  await registrarSesion(cred.user);
  return cred.user;
}

export async function entrarGoogle(): Promise<User> {
  const auth = firebaseAuth();
  await setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  const cred = await signInWithPopup(auth, new GoogleAuthProvider());
  await registrarSesion(cred.user);
  return cred.user;
}

export async function salir(user: User | null): Promise<void> {
  if (user) {
    await llamar(user, '/api/security/sessions', {
      method: 'POST',
      body: { action: 'close', sessionId: sessionId() },
    }).catch(() => undefined);
  }
  localStorage.removeItem(COMPANY_KEY);
  await signOut(firebaseAuth());
}

export function sessionId(): string {
  let id = localStorage.getItem(SESSION_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

function rotarSessionId(): string {
  const id = crypto.randomUUID();
  localStorage.setItem(SESSION_KEY, id);
  return id;
}

/** Heartbeat igual que la app principal: registra la sesión activa del teléfono. */
export async function registrarSesion(user: User): Promise<void> {
  const enviar = (sid: string) =>
    llamar(user, '/api/security/sessions', {
      method: 'POST',
      body: { action: 'heartbeat', sessionId: sid, locationLabel: 'Ruta Mayorista (PWA)' },
      sessionIdOverride: sid,
    });
  let res = await enviar(sessionId()).catch(() => null);
  if (res && res.status === 403) {
    // Sesión revocada o vencida: se rota el id y se registra una nueva.
    res = await enviar(rotarSessionId()).catch(() => null);
  }
  if (!res || !res.ok) {
    throw new Error('No se pudo registrar la sesión. Revisa tu conexión e inténtalo otra vez.');
  }
}

export type RespuestaApi = { status: number; ok: boolean; data: Record<string, unknown> };

export async function llamar(
  user: User,
  ruta: string,
  opts: { method?: string; body?: Record<string, unknown>; sessionIdOverride?: string } = {},
): Promise<RespuestaApi> {
  const token = await user.getIdToken();
  const res = await fetch(`${API_URL}${ruta}`, {
    method: opts.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-contabflow-session-id': opts.sessionIdOverride ?? sessionId(),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, ok: res.ok, data };
}

export function esMfaRequerido(res: RespuestaApi): boolean {
  return res.data?.code === 'MFA_REQUIRED' || res.data?.code === 'MFA_ENROLL_REQUIRED';
}

export async function verificarDosPasos(user: User, codigo: string): Promise<void> {
  const res = await llamar(user, '/api/security/mfa', {
    method: 'POST',
    body: { action: 'verify', code: codigo.trim() },
  });
  if (!res.ok) throw new Error(String(res.data?.error || 'Código no válido.'));
}

/** Empresas del usuario: perfil (companyIds) + lista validada por membresía. */
export async function cargarEmpresas(user: User): Promise<Empresa[]> {
  const perfil = await llamar(user, '/api/auth/profile', {
    method: 'POST',
    body: { action: 'mark-login' },
  });
  if (!perfil.ok) {
    if (esMfaRequerido(perfil)) throw Object.assign(new Error('MFA'), { code: 'MFA_REQUIRED' });
    throw new Error(String(perfil.data?.error || 'No se pudo cargar tu perfil.'));
  }
  const p = (perfil.data?.profile ?? {}) as { companyIds?: string[] };
  const ids = Array.isArray(p.companyIds) ? p.companyIds : [];
  if (ids.length === 0) return [];
  const lista = await llamar(user, `/api/company/list?companyIds=${encodeURIComponent(ids.join(','))}`);
  if (!lista.ok) throw new Error(String(lista.data?.error || 'No se pudieron cargar tus empresas.'));
  const companies = (lista.data?.companies ?? []) as Array<Record<string, unknown>>;
  return companies.map((c) => ({
    id: String(c.id),
    nombre: String(c.name ?? c.legalName ?? 'Empresa'),
    plan: typeof c.plan === 'string' ? c.plan : undefined,
  }));
}

export function empresaGuardada(): string | null {
  return localStorage.getItem(COMPANY_KEY);
}
export function guardarEmpresa(id: string): void {
  localStorage.setItem(COMPANY_KEY, id);
}

export async function cargarBootstrap(user: User, companyId: string): Promise<Bootstrap> {
  const res = await llamar(user, `/api/ruta/bootstrap?companyId=${encodeURIComponent(companyId)}`);
  if (!res.ok) {
    if (esMfaRequerido(res)) throw Object.assign(new Error('MFA'), { code: 'MFA_REQUIRED' });
    throw new Error(String(res.data?.error || 'No se pudo cargar la ruta.'));
  }
  return res.data as unknown as Bootstrap;
}

/**
 * Enviador de la cola: 4xx de validación = error definitivo visible;
 * red/5xx/sesión/MFA = reintentable con motivo, para que la app reintente
 * sola o lleve a entrar/verificar conservando la cola (mismo UUID).
 */
export function enviadorCola(user: User): (op: OperacionCola) => Promise<ResultadoEnvio> {
  return async (op) => {
    let res: RespuestaApi;
    try {
      res = await llamar(user, op.ruta, { method: 'POST', body: op.cuerpo });
      if ((res.status === 401 || res.status === 403) && !esMfaRequerido(res)) {
        // Sesión registrada vencida/revocada: se registra de nuevo y se
        // reintenta la misma operación una vez, sin duplicar (UUID igual).
        await registrarSesion(user).catch(() => undefined);
        res = await llamar(user, op.ruta, { method: 'POST', body: op.cuerpo });
      }
    } catch {
      return { ok: false, error: 'Sin conexión.', reintentable: true, tipo: 'red' };
    }
    if (res.ok) return { ok: true, duplicada: res.data?.duplicada === true };
    if (esMfaRequerido(res)) {
      return {
        ok: false,
        error: 'Falta verificar el código de dos pasos.',
        reintentable: true,
        tipo: 'mfa',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error: 'Tu sesión venció. Entra otra vez y se manda solo.',
        reintentable: true,
        tipo: 'sesion',
      };
    }
    const error = String(res.data?.error || `Error ${res.status}`);
    const codigo = typeof res.data?.code === 'string' ? res.data.code : undefined;
    if (res.status >= 500) return { ok: false, error, reintentable: true, tipo: 'servidor', codigo };
    return { ok: false, error, reintentable: false, tipo: 'validacion', codigo };
  };
}
