import 'server-only';
import { adminDb } from './firebase-admin';
import type { RutaCarga, RutaCierre, RutaOperacion } from './ruta-api';

/** Lecturas del panel de la API de ruta sobre las colecciones de cada empresa. */
const iso = (v: any): string | null => (!v ? null : typeof v.toDate === 'function' ? v.toDate().toISOString() : typeof v === 'string' ? v : null);
const clean = (v: unknown) => String(v ?? '').trim();

async function nombresEmpresa(ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  const snaps = await Promise.all(unicos.map((id) => adminDb().collection('companies').doc(id).get().catch(() => null)));
  return new Map(unicos.map((id, i) => [id, clean(snaps[i]?.data()?.name) || id]));
}
const companyIdDe = (path: string) => path.split('/')[1] ?? '';

export async function listRutaOperaciones(limit = 300): Promise<RutaOperacion[]> {
  const snap = await adminDb().collectionGroup('ruta_operaciones').limit(limit).get().catch(() => null);
  if (!snap) return [];
  const nombres = await nombresEmpresa(snap.docs.map((d) => clean(d.data().companyId) || companyIdDe(d.ref.path)));
  return snap.docs.map((doc) => {
    const d = doc.data();
    const companyId = clean(d.companyId) || companyIdDe(doc.ref.path);
    return {
      id: doc.id, companyId, companyName: nombres.get(companyId) ?? companyId,
      tipo: clean(d.tipo), estado: clean(d.estado) || 'registrada', fecha: clean(d.fecha),
      email: clean(d.email), monto: Number(d.monto) || 0,
      intentosDuplicados: Number(d.intentosDuplicados) || 0, error: clean(d.error),
      detalle: (d.detalle ?? {}) as Record<string, any>,
      resultado: (d.resultado ?? {}) as Record<string, any>,
      createdAt: iso(d.createdAt),
    };
  }).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

export async function listRutaCargas(fecha: string): Promise<RutaCarga[]> {
  const snap = await adminDb().collectionGroup('ruta_carga_dia').limit(300).get().catch(() => null);
  if (!snap) return [];
  return snap.docs.filter((d) => clean(d.data().fecha) === fecha).map((doc) => {
    const d = doc.data();
    return {
      id: doc.id, companyId: clean(d.companyId) || companyIdDe(doc.ref.path),
      fecha: clean(d.fecha), email: clean(d.email),
      items: Object.entries((d.items ?? {}) as Record<string, any>).map(([productoId, i]) => ({
        productoId, nombre: clean(i.nombre), cargado: Number(i.cargado) || 0,
        vendido: Number(i.vendido) || 0, consumo: Number(i.consumo) || 0, merma: Number(i.merma) || 0,
        restante: Math.round(((Number(i.cargado) || 0) + (Number(i.traspasoNeto) || 0)
          - (Number(i.vendido) || 0) - (Number(i.consumo) || 0) - (Number(i.merma) || 0)) * 1e6) / 1e6,
      })),
    };
  });
}

export async function listRutaCierres(fecha: string): Promise<RutaCierre[]> {
  const snap = await adminDb().collectionGroup('ruta_cierres').limit(300).get().catch(() => null);
  if (!snap) return [];
  return snap.docs.filter((d) => clean(d.data().fecha) === fecha).map((doc) => {
    const d = doc.data();
    return {
      id: doc.id, companyId: clean(d.companyId) || companyIdDe(doc.ref.path),
      fecha: clean(d.fecha), email: clean(d.email), ventas: Number(d.ventas) || 0,
      abonos: Number(d.abonos) || 0, gastos: Number(d.gastos) || 0,
      efectivoEsperado: Number(d.efectivoEsperado) || 0,
      efectivoContado: d.efectivoContado == null ? null : Number(d.efectivoContado),
      diferencia: d.diferencia == null ? null : Number(d.diferencia),
      operaciones: Number(d.operaciones) || 0,
    };
  });
}
