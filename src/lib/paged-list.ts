import { Timestamp } from 'firebase-admin/firestore';

/**
 * Listas paginadas por período (ítem 48): de la más reciente a la más antigua, en páginas de 50.
 * Una sola condición de rango y el orden sobre el mismo campo: Firestore no pide índice compuesto.
 */

export const PAGE_SIZE = 50;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export type PageParams = { from: string; to: string; cursor: string; limit: number };

export function parsePageParams(searchParams: URLSearchParams): PageParams {
  const pick = (key: string) => {
    const value = String(searchParams.get(key) ?? '').trim();
    return ISO.test(value) ? value : '';
  };
  const limit = Number(searchParams.get('limit'));
  return {
    from: pick('from'),
    to: pick('to'),
    cursor: String(searchParams.get('cursor') ?? '').trim().slice(0, 200),
    limit: Number.isInteger(limit) && limit > 0 && limit <= 200 ? limit : PAGE_SIZE,
  };
}

/**
 * Una página de documentos con `dateField` dentro de [from, to], ordenados de más reciente a más
 * antiguo. `timestamp: true` cuando el campo es un Timestamp (p. ej. createdAt) y no un texto AAAA-MM-DD.
 * `nextCursor` es el id del último documento entregado, o null si no hay más.
 */
export async function pageByDate(
  collection: FirebaseFirestore.CollectionReference,
  dateField: string,
  params: PageParams,
  options: { timestamp?: boolean } = {}
) {
  const bound = (date: string, end: boolean) =>
    options.timestamp ? Timestamp.fromDate(new Date(`${date}T${end ? '23:59:59.999' : '00:00:00.000'}-05:00`)) : date;
  let query: FirebaseFirestore.Query = collection;
  if (params.from) query = query.where(dateField, '>=', bound(params.from, false));
  if (params.to) query = query.where(dateField, '<=', bound(params.to, true));
  query = query.orderBy(dateField, 'desc').limit(params.limit + 1);
  if (params.cursor) {
    const last = await collection.doc(params.cursor).get();
    if (last.exists) query = query.startAfter(last);
  }
  const snap = await query.get();
  const docs = snap.docs.slice(0, params.limit);
  return { docs, nextCursor: snap.docs.length > params.limit ? docs[docs.length - 1]?.id ?? null : null };
}
