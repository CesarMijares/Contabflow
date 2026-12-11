import { adminDb } from '@/lib/firebase-admin';

/**
 * Lecturas por lotes para no traer colecciones completas (ítem 47).
 * Firestore acepta hasta 30 valores en un `in` y conviene no pedir más de 100 documentos por getAll.
 */

const chunk = <T,>(values: T[], size: number) => {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
};

/** Documentos de una colección cuyo campo está en la lista (sin repetir y sin valores vacíos). */
export async function whereIn(
  collection: FirebaseFirestore.CollectionReference,
  field: string,
  values: Array<string | number>
): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const unique = [...new Set(values.filter((v) => v !== '' && v !== null && v !== undefined))];
  if (!unique.length) return [];
  const snaps = await Promise.all(chunk(unique, 30).map((part) => collection.where(field, 'in', part).get()));
  const seen = new Set<string>();
  return snaps.flatMap((s) => s.docs).filter((d) => (seen.has(d.ref.path) ? false : (seen.add(d.ref.path), true)));
}

/** Documentos por id; omite los que no existen. */
export async function getByIds(collection: FirebaseFirestore.CollectionReference, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const parts = await Promise.all(chunk(unique, 100).map((part) => adminDb.getAll(...part.map((id) => collection.doc(id)))));
  return parts.flat().filter((d) => d.exists);
}
