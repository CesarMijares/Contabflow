import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { HttpError } from '@/lib/http-error';
import { sanitizarUbicacion, type Asociacion, type Ubicacion } from '@/lib/ubicaciones';

/** Catálogo de ubicaciones de la empresa: config/ubicaciones. */
export const ubicacionesRef = (companyId: string) => adminDb.collection('companies').doc(companyId).collection('config').doc('ubicaciones');

export const leerCatalogo = (snap: DocumentSnapshot) => ({
  asociaciones: (snap.data()?.asociaciones ?? []) as Asociacion[],
  version: Number(snap.data()?.version ?? 0),
});

export const loadUbicaciones = async (companyId: string) => leerCatalogo(await ubicacionesRef(companyId).get());

/** Ubicación lista para guardar en el cliente; un 400 con el motivo si no corresponde al catálogo. */
export async function ubicacionDeCliente(companyId: string, raw: unknown): Promise<Ubicacion | null> {
  if (!raw) return null;
  const r = sanitizarUbicacion(raw, (await loadUbicaciones(companyId)).asociaciones);
  if ('error' in r) throw new HttpError(r.error, 400);
  return r.ubicacion;
}
