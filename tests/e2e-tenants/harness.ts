/**
 * Llama a los route handlers reales de src/app/api como lo haría Next.js,
 * con usuarios y sesiones del Firebase en memoria.
 */
import path from 'node:path';
import { NextRequest } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb, users, tokenFor, dumpStore } from '@/lib/firebase-admin';

const API_DIR = path.resolve(__dirname, '../../src/app/api');

// Sin red: cualquier llamada externa (SRI, Datafast, Stripe, Genkit) falla de inmediato.
globalThis.fetch = (async (input: any) => {
  throw new Error(`Red bloqueada en pruebas: ${String(input?.url ?? input)}`);
}) as typeof fetch;

export type TestUser = { uid: string; email: string; sessionId: string };

export async function createUser(
  uid: string,
  email: string,
  opts: { emailVerified?: boolean; provider?: 'password' | 'google.com'; createdAt?: number; withProfile?: boolean } = {}
): Promise<TestUser> {
  users.set(uid, { uid, email, displayName: uid, emailVerified: opts.emailVerified, provider: opts.provider, createdAt: opts.createdAt });
  const sessionId = `ses-${uid}`;
  await adminDb.collection('users').doc(uid).collection('sessions').doc(sessionId).set({
    status: 'active',
    lastSeenAt: Timestamp.now(),
    createdAt: Timestamp.now(),
  });
  if (opts.withProfile !== false) {
    await adminDb.collection('users').doc(uid).set({ uid, email, status: 'active', companyIds: [] }, { merge: true });
  }
  return { uid, email, sessionId };
}

export type CallOptions = {
  user?: TestUser | null;
  query?: Record<string, string>;
  body?: unknown;
  params?: Record<string, string>;
  headers?: Record<string, string>;
};

export type CallResult = { status: number; text: string; json: any };

const moduleCache = new Map<string, any>();
export async function loadRoute(route: string) {
  if (!moduleCache.has(route)) moduleCache.set(route, await import(path.join(API_DIR, route, 'route.ts')));
  return moduleCache.get(route);
}

export async function call(route: string, method: string, opts: CallOptions = {}): Promise<CallResult> {
  const mod = await loadRoute(route);
  const handler = mod[method];
  if (typeof handler !== 'function') throw new Error(`${route} no exporta ${method}`);
  const url = new URL(`http://localhost/api/${route}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
  const headers = new Headers({ 'content-type': 'application/json' });
  if (opts.user) {
    headers.set('authorization', `Bearer ${tokenFor(opts.user.uid)}`);
    headers.set('x-contabflow-session-id', opts.user.sessionId);
  }
  for (const [k, v] of Object.entries(opts.headers ?? {})) headers.set(k, v);
  const init: any = { method, headers };
  if (opts.body instanceof FormData) {
    headers.delete('content-type'); // la pone NextRequest con el boundary del multipart
    init.body = opts.body;
  } else if (opts.body !== undefined && method !== 'GET') init.body = JSON.stringify(opts.body);
  const req = new NextRequest(url, init);
  (globalThis as any).__contabflowTestHeaders = headers;
  const ctx = { params: Promise.resolve(opts.params ?? {}) };
  const origError = console.error;
  const origWarn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  let res: Response;
  try {
    res = await handler(req, ctx);
  } catch (error) {
    // Un handler que lanza sin capturar = 500 en Next.js
    return { status: 500, text: String((error as Error)?.message), json: null };
  } finally {
    console.error = origError;
    console.warn = origWarn;
  }
  const text = res.body ? await res.text() : '';
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json };
}

export async function ok(route: string, method: string, opts: CallOptions) {
  const r = await call(route, method, opts);
  if (r.status >= 300) throw new Error(`${method} ${route} -> ${r.status}: ${r.text.slice(0, 300)}`);
  return r.json;
}

/** Copia serializada de todo lo que cuelga de companies/{id} (para detectar escrituras cruzadas). */
export function snapshotCompany(companyId: string) {
  const out: Record<string, string> = {};
  for (const [k, v] of dumpStore()) {
    if (k === `companies/${companyId}` || k.startsWith(`companies/${companyId}/`)) out[k] = JSON.stringify(v);
  }
  return out;
}

export function diffSnapshots(before: Record<string, string>, after: Record<string, string>) {
  const changes: string[] = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[k] !== after[k]) changes.push(`${k in before ? (k in after ? 'modificado' : 'borrado') : 'creado'}: ${k}`);
  }
  return changes;
}
