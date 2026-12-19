/**
 * Firestore + Auth en memoria para pruebas E2E de las rutas API sin conectarse a Firebase.
 * Implementa lo que usan las rutas: colecciones anidadas, get/set/update/delete/create,
 * where/orderBy/limit, batch, runTransaction y los FieldValue reales del Admin SDK.
 */
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

type Data = Record<string, any>;
const store = new Map<string, Data>(); // ruta completa de documento -> datos
let autoId = 0;
const newId = () => `id${(++autoId).toString(36).padStart(6, '0')}${Math.random().toString(36).slice(2, 8)}`;

export function resetStore() {
  store.clear();
}
export function dumpStore() {
  return store;
}

function clone<T>(v: T): T {
  if (v instanceof Timestamp || v instanceof Date) return v;
  if (Array.isArray(v)) return v.map(clone) as T;
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const out: Data = {};
    for (const [k, x] of Object.entries(v)) out[k] = clone(x);
    return out as T;
  }
  return v;
}

const isTransform = (v: unknown): v is FieldValue => v instanceof FieldValue;

function applyValue(current: any, value: any): any {
  if (isTransform(value)) {
    const name = (value as any).methodName as string;
    if (name === 'FieldValue.serverTimestamp') return Timestamp.now();
    if (name === 'FieldValue.increment') return (Number(current) || 0) + (value as any).operand;
    if (name === 'FieldValue.arrayUnion') {
      const arr = Array.isArray(current) ? [...current] : [];
      for (const e of (value as any).elements) if (!arr.some((x) => JSON.stringify(x) === JSON.stringify(e))) arr.push(e);
      return arr;
    }
    if (name === 'FieldValue.arrayRemove') {
      const arr = Array.isArray(current) ? current : [];
      return arr.filter((x) => !(value as any).elements.some((e: any) => JSON.stringify(x) === JSON.stringify(e)));
    }
    if (name === 'FieldValue.delete') return undefined;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const base = current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
    for (const [k, v] of Object.entries(value)) {
      const r = applyValue(base[k], v);
      if (r === undefined) delete base[k];
      else base[k] = r;
    }
    return base;
  }
  return clone(value);
}

function setPath(obj: Data, path: string, value: any) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] = cur[parts[i]] && typeof cur[parts[i]] === 'object' ? { ...cur[parts[i]] } : {};
    cur = cur[parts[i]];
  }
  const last = parts[parts.length - 1];
  const r = applyValue(cur[last], value);
  if (r === undefined) delete cur[last];
  else cur[last] = r;
}

function getField(data: Data, path: string) {
  if (path === '__name__') return undefined;
  return path.split('.').reduce((acc: any, k) => (acc == null ? undefined : acc[k]), data);
}

function comparable(v: any) {
  if (v instanceof Timestamp) return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return v;
}

class DocSnap {
  constructor(public ref: DocRef, private _data: Data | undefined) {}
  get id() {
    return this.ref.id;
  }
  get exists() {
    return this._data !== undefined;
  }
  data() {
    return this._data === undefined ? undefined : clone(this._data);
  }
  get(field: string) {
    return this._data ? getField(this._data, field) : undefined;
  }
  get createTime() {
    return Timestamp.now();
  }
  get updateTime() {
    return Timestamp.now();
  }
}

class QuerySnap {
  constructor(public docs: DocSnap[]) {}
  get size() {
    return this.docs.length;
  }
  get empty() {
    return this.docs.length === 0;
  }
  forEach(fn: (d: DocSnap) => void) {
    this.docs.forEach(fn);
  }
}

export class DocRef {
  constructor(public path: string) {}
  get id() {
    return this.path.split('/').pop()!;
  }
  get parent() {
    return new CollRef(this.path.split('/').slice(0, -1).join('/'));
  }
  collection(name: string) {
    return new CollRef(`${this.path}/${name}`);
  }
  async get() {
    return new DocSnap(this, store.get(this.path));
  }
  async set(data: Data, options?: { merge?: boolean; mergeFields?: string[] }) {
    const base = options?.merge || options?.mergeFields ? store.get(this.path) ?? {} : {};
    store.set(this.path, applyValue(base, data));
    return { writeTime: Timestamp.now() };
  }
  async create(data: Data) {
    if (store.has(this.path)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
    return this.set(data);
  }
  async update(data: Data, ...rest: any[]) {
    const current = store.get(this.path);
    if (!current) throw Object.assign(new Error(`NOT_FOUND: ${this.path}`), { code: 5 });
    const next = { ...current };
    if (typeof data === 'string') {
      const pairs = [data, ...rest];
      for (let i = 0; i < pairs.length; i += 2) setPath(next, pairs[i], pairs[i + 1]);
    } else {
      for (const [k, v] of Object.entries(data)) setPath(next, k, v);
    }
    store.set(this.path, next);
    return { writeTime: Timestamp.now() };
  }
  async delete() {
    store.delete(this.path);
    return { writeTime: Timestamp.now() };
  }
  async listCollections() {
    const prefix = `${this.path}/`;
    const names = new Set<string>();
    for (const key of store.keys()) if (key.startsWith(prefix)) names.add(key.slice(prefix.length).split('/')[0]);
    return [...names].map((n) => this.collection(n));
  }
  isEqual(other: DocRef) {
    return other?.path === this.path;
  }
}

type Filter = { field: string; op: string; value: any };

class Query {
  constructor(
    public path: string,
    protected filters: Filter[] = [],
    protected orders: { field: string; dir: string }[] = [],
    protected max?: number,
    protected skip = 0,
    protected group = false,
    protected after?: string
  ) {}
  where(field: any, op: string, value: any) {
    const f = typeof field === 'string' ? field : String(field);
    return new Query(this.path, [...this.filters, { field: f, op, value }], this.orders, this.max, this.skip, this.group, this.after);
  }
  orderBy(field: string, dir = 'asc') {
    return new Query(this.path, this.filters, [...this.orders, { field, dir }], this.max, this.skip, this.group, this.after);
  }
  limit(n: number) {
    return new Query(this.path, this.filters, this.orders, n, this.skip, this.group, this.after);
  }
  limitToLast(n: number) {
    return this.limit(n);
  }
  offset(n: number) {
    return new Query(this.path, this.filters, this.orders, this.max, n, this.group, this.after);
  }
  /** Como Firestore con un documento: sigue después de él en el orden de la consulta. */
  startAfter(snap?: any) {
    const path = snap?.ref?.path;
    return path ? new Query(this.path, this.filters, this.orders, this.max, this.skip, this.group, path) : this;
  }
  select() {
    return this;
  }
  count() {
    return { get: async () => { const snap = await this.get(); return { data: () => ({ count: snap.size }) }; } };
  }
  private matches(data: Data, f: Filter) {
    const v = comparable(getField(data, f.field));
    const x = comparable(f.value);
    switch (f.op) {
      case '==': return JSON.stringify(v) === JSON.stringify(x);
      case '!=': return JSON.stringify(v) !== JSON.stringify(x);
      case '<': return v < x;
      case '<=': return v <= x;
      case '>': return v > x;
      case '>=': return v >= x;
      case 'in': return (x as any[]).some((e) => JSON.stringify(comparable(e)) === JSON.stringify(v));
      case 'not-in': return !(x as any[]).some((e) => JSON.stringify(comparable(e)) === JSON.stringify(v));
      case 'array-contains': return Array.isArray(v) && v.some((e) => JSON.stringify(e) === JSON.stringify(x));
      case 'array-contains-any': return Array.isArray(v) && v.some((e) => (x as any[]).some((y) => JSON.stringify(e) === JSON.stringify(y)));
      default: throw new Error(`Operador no soportado en el fake: ${f.op}`);
    }
  }
  async get() {
    const depth = this.path.split('/').length + 1;
    let docs: DocSnap[] = [];
    for (const [key, data] of store) {
      const parts = key.split('/');
      const inColl = this.group
        ? parts.length % 2 === 0 && parts[parts.length - 2] === this.path
        : key.startsWith(`${this.path}/`) && parts.length === depth;
      if (!inColl) continue;
      if (this.filters.every((f) => this.matches(data, f))) docs.push(new DocSnap(new DocRef(key), data));
    }
    for (const o of [...this.orders].reverse()) {
      docs.sort((a, b) => {
        const va = comparable(getField(a.data()!, o.field));
        const vb = comparable(getField(b.data()!, o.field));
        const c = va === vb ? 0 : va === undefined ? -1 : vb === undefined ? 1 : va < vb ? -1 : 1;
        return o.dir === 'desc' ? -c : c;
      });
    }
    if (this.after) {
      const index = docs.findIndex((d: any) => d.ref?.path === this.after);
      docs = index >= 0 ? docs.slice(index + 1) : docs;
    }
    docs = docs.slice(this.skip, this.max !== undefined ? this.skip + this.max : undefined);
    return new QuerySnap(docs);
  }
}

export class CollRef extends Query {
  constructor(path: string) {
    super(path);
  }
  get id() {
    return this.path.split('/').pop()!;
  }
  doc(id?: string) {
    return new DocRef(`${this.path}/${id ?? newId()}`);
  }
  async add(data: Data) {
    const ref = this.doc();
    await ref.set(data);
    return ref;
  }
  async listDocuments() {
    return (await this.get()).docs.map((d) => d.ref);
  }
}

class Batch {
  private ops: (() => Promise<unknown>)[] = [];
  set(ref: DocRef, data: Data, opts?: any) { this.ops.push(() => ref.set(data, opts)); return this; }
  update(ref: DocRef, data: Data) { this.ops.push(() => ref.update(data)); return this; }
  delete(ref: DocRef) { this.ops.push(() => ref.delete()); return this; }
  create(ref: DocRef, data: Data) { this.ops.push(() => ref.create(data)); return this; }
  async commit() { for (const op of this.ops) await op(); return []; }
}

class Tx extends Batch {
  async get(refOrQuery: DocRef | Query) {
    return refOrQuery.get();
  }
  async getAll(...refs: DocRef[]) {
    return Promise.all(refs.map((r) => r.get()));
  }
}

let txQueue: Promise<void> = Promise.resolve();

export const adminDb = {
  collection: (name: string) => new CollRef(name),
  /** Colecciones raíz con al menos un documento (como en Firestore real). */
  async listCollections() {
    const names = new Set<string>();
    for (const key of store.keys()) names.add(key.split('/')[0]);
    return [...names].sort().map((n) => new CollRef(n));
  },
  doc: (path: string) => new DocRef(path),
  collectionGroup: (name: string) => new Query(name, [], [], undefined, 0, true),
  batch: () => new Batch(),
  bulkWriter: () => {
    const b = new Batch();
    return { ...b, set: b.set.bind(b), update: b.update.bind(b), delete: b.delete.bind(b), create: b.create.bind(b), close: () => b.commit(), flush: () => b.commit() };
  },
  // Las transacciones reales son serializables: se ejecutan una tras otra para que
  // dos escrituras concurrentes no lean el mismo estado (como hace Firestore al reintentar).
  async runTransaction<T>(fn: (tx: Tx) => Promise<T>) {
    const previous = txQueue;
    let release!: () => void;
    txQueue = new Promise<void>((resolve) => (release = resolve));
    await previous;
    try {
      const tx = new Tx();
      const result = await fn(tx);
      await tx.commit();
      return result;
    } finally {
      release();
    }
  },
  async getAll(...refs: DocRef[]) {
    return Promise.all(refs.map((r) => r.get()));
  },
  async recursiveDelete(ref: DocRef | CollRef) {
    for (const key of [...store.keys()]) if (key === ref.path || key.startsWith(`${ref.path}/`)) store.delete(key);
  },
};

// ---------- Auth ----------
export type FakeUser = {
  uid: string;
  email: string;
  displayName?: string;
  emailVerified?: boolean;
  provider?: 'password' | 'google.com';
  createdAt?: number;
};
export const users = new Map<string, FakeUser>();
export const tokenFor = (uid: string) => `test-token:${uid}`;

export const rawAdminAuth = {
  async verifyIdToken(token: string, _checkRevoked?: boolean) {
    if (!token?.startsWith('test-token:')) throw new Error('Token inválido');
    const uid = token.slice('test-token:'.length);
    const user = users.get(uid);
    if (!user) throw new Error('Usuario inexistente');
    return {
      uid,
      email: user.email,
      email_verified: user.emailVerified !== false,
      name: user.displayName,
      auth_time: Math.floor(Date.now() / 1000),
      firebase: { sign_in_provider: user.provider || 'password' },
    };
  },
  async getUser(uid: string) {
    const u = users.get(uid);
    if (!u) throw Object.assign(new Error('user-not-found'), { code: 'auth/user-not-found' });
    return {
      ...u,
      emailVerified: u.emailVerified !== false,
      providerData: [{ providerId: u.provider || 'password' }],
      customClaims: {},
      metadata: { creationTime: new Date(u.createdAt ?? Date.now()).toUTCString() },
    };
  },
  async deleteUser(uid: string) {
    users.delete(uid);
  },
  async listUsers(_max = 1000, _pageToken?: string) {
    return { users: [...users.values()].map((u) => ({ uid: u.uid, email: u.email })), pageToken: undefined as string | undefined };
  },
  async getUserByEmail(email: string) {
    const u = [...users.values()].find((x) => x.email === email);
    if (!u) throw Object.assign(new Error('user-not-found'), { code: 'auth/user-not-found' });
    return { ...u, emailVerified: true, providerData: [], customClaims: {}, metadata: {} };
  },
  async updateUser(uid: string, patch: Partial<FakeUser> & { disabled?: boolean }) {
    const u = users.get(uid);
    if (!u) throw Object.assign(new Error('user-not-found'), { code: 'auth/user-not-found' });
    users.set(uid, { ...u, ...patch });
    return users.get(uid);
  },
  async createUser({ email, displayName, emailVerified }: { email: string; displayName?: string; emailVerified?: boolean }) {
    const uid = newId();
    users.set(uid, { uid, email, displayName, emailVerified });
    return { uid, email, displayName };
  },
  async generateEmailVerificationLink() { return 'https://ejemplo.test/verificar'; },
  async generatePasswordResetLink() { return 'https://ejemplo.test/reset'; },
  async setCustomUserClaims() {},
  async revokeRefreshTokens() {},
};

/** Igual que en producción: adminAuth aplica la verificación en dos pasos; rawAdminAuth no. */
export const adminAuth = {
  ...rawAdminAuth,
  async verifyIdToken(token: string) {
    const decoded = await rawAdminAuth.verifyIdToken(token);
    const { enforceMfaForCurrentRequest } = await import('@/lib/mfa-guard');
    await enforceMfaForCurrentRequest(decoded);
    return decoded;
  },
};

const firestoreFn = Object.assign(() => adminDb, { FieldValue, Timestamp });
const admin = {
  apps: [{}],
  firestore: firestoreFn,
  auth: () => adminAuth,
  credential: { cert: () => ({}) },
  initializeApp: () => ({}),
};
export default admin;
