/**
 * Inventario de una base de Firestore para verificar una restauración: cuenta los documentos
 * de cada colección raíz y de las subcolecciones de cada empresa y usuario. Usa agregaciones
 * count() (una lectura por cada 1000 documentos), no descarga los datos.
 */

type CountableQuery = { count(): { get(): Promise<{ data(): { count: number } }> } };
type DocLike = { id: string; listCollections(): Promise<CollectionLike[]> };
type CollectionLike = CountableQuery & { id: string; listDocuments(): Promise<DocLike[]> };
export type DatabaseLike = { listCollections(): Promise<CollectionLike[]> };

/** Colecciones raíz cuyas subcolecciones se cuentan documento por documento. */
export const COLECCIONES_CON_SUBCOLECCIONES = ['companies', 'users'] as const;

/** Clave → cantidad. Ej.: "facturas" o "companies/abc/facturas". */
export type Inventario = Record<string, number>;

const contar = async (q: CountableQuery) => (await q.count().get()).data().count;

export async function inventoryDatabase(db: DatabaseLike, opciones: { profundidad?: readonly string[] } = {}): Promise<Inventario> {
  const conHijos = new Set(opciones.profundidad ?? COLECCIONES_CON_SUBCOLECCIONES);
  const inventario: Inventario = {};
  for (const coleccion of await db.listCollections()) {
    inventario[coleccion.id] = await contar(coleccion);
    if (!conHijos.has(coleccion.id)) continue;
    for (const doc of await coleccion.listDocuments()) {
      for (const sub of await doc.listCollections()) {
        inventario[`${coleccion.id}/${doc.id}/${sub.id}`] = await contar(sub);
      }
    }
  }
  return inventario;
}

export type Diferencia = { ruta: string; origen: number; copia: number };

/** Rutas cuya cantidad difiere (incluye las que faltan de un lado). */
export function diffInventories(origen: Inventario, copia: Inventario): Diferencia[] {
  const rutas = new Set([...Object.keys(origen), ...Object.keys(copia)]);
  return [...rutas]
    .sort()
    .map((ruta) => ({ ruta, origen: origen[ruta] ?? 0, copia: copia[ruta] ?? 0 }))
    .filter((d) => d.origen !== d.copia);
}

export function totalDocuments(inventario: Inventario) {
  return Object.values(inventario).reduce((suma, n) => suma + n, 0);
}
