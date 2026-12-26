import type { AlmacenCola } from './cola';
import type { Bootstrap, OperacionCola } from './tipos';

/** IndexedDB mínimo, sin dependencias: bootstrap cacheado + cola de operaciones. */

const DB = 'ruta-mayorista';
const VERSION = 1;

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cola')) db.createObjectStore('cola', { keyPath: 'uuid' });
      if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  store: string,
  modo: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return abrir().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, modo);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

export const almacenColaIdb: AlmacenCola = {
  async listar() {
    return (await tx<OperacionCola[]>('cola', 'readonly', (s) => s.getAll())) ?? [];
  },
  async guardar(op) {
    await tx('cola', 'readwrite', (s) => s.put(op));
  },
  async borrar(uuid) {
    await tx('cola', 'readwrite', (s) => s.delete(uuid));
  },
};

export async function guardarBootstrap(companyId: string, data: Bootstrap): Promise<void> {
  await tx('cache', 'readwrite', (s) => s.put({ data, guardadoEn: new Date().toISOString() }, `bootstrap:${companyId}`));
}

export async function leerBootstrap(
  companyId: string,
): Promise<{ data: Bootstrap; guardadoEn: string } | null> {
  const v = await tx<{ data: Bootstrap; guardadoEn: string } | undefined>(
    'cache',
    'readonly',
    (s) => s.get(`bootstrap:${companyId}`),
  );
  return v ?? null;
}
