import 'server-only';
import admin from 'firebase-admin';
import { adminDb, serverTimestamp } from './firebase-admin';
import { clean } from './fase1';
import { listCompanies, getCompany360 } from './data';
import {
  aggregateSri, canRetrySri, certStatus, classifySriState, impersonationExpiry,
  SRI_COLLECTIONS, SRI_COLLECTION_LABEL,
  type CertStatus, type SriCollection, type SriDocRow,
} from './fase3';
import type { InternalActor } from './internal-user';

/**
 * Fase 3 sobre el modelo real de la app principal. Lecturas acotadas:
 * comprobantes por collectionGroup (500 por tipo) y certificados por
 * collectionGroup('config') filtrando el doc perfil_firma.
 */
const iso = (v: any): string | null =>
  (!v ? null : typeof v.toDate === 'function' ? v.toDate().toISOString() : typeof v === 'string' ? v : null);
const ts = (d: Date) => admin.firestore.Timestamp.fromDate(d);

function toDoc(companyId: string, collection: SriCollection, id: string, d: Record<string, any>): SriDocRow {
  const estado = clean(d.estadoSRI) || 'No enviado';
  return {
    companyId, collection, id,
    numero: clean(d.numero) || id,
    fechaEmision: iso(d.fechaEmision) || clean(d.fechaEmision) || null,
    total: Number(d.total) || 0,
    estadoSRI: estado,
    clase: classifySriState(estado),
    clienteNombre: clean(d.clienteNombre) || clean(d.proveedorNombre) || '',
    requiereRevision: d.sriRequiereRevision === true,
    intentos: Number(d.sriReintento?.intentos) || 0,
    proximoReintento: iso(d.sriReintento?.proximo),
  };
}

async function problemDocs(limitPerCollection = 500): Promise<SriDocRow[]> {
  const db = adminDb();
  const snaps = await Promise.all(SRI_COLLECTIONS.map(async (collection) => {
    const snap = await db.collectionGroup(collection).limit(limitPerCollection).get().catch(() => null);
    return (snap?.docs || []).map((doc) => {
      // companies/{companyId}/{collection}/{docId}
      const companyId = doc.ref.parent.parent?.id || '';
      return toDoc(companyId, collection, doc.id, doc.data());
    });
  }));
  return snaps.flat().filter((d) => d.companyId && !['autorizado', 'no_aplica', 'sin_enviar'].includes(d.clase));
}

async function certMap(): Promise<Map<string, { status: CertStatus; vigencia: string | null; nombre: string }>> {
  const db = adminDb();
  const snap = await db.collectionGroup('config').limit(1000).get().catch(() => null);
  const map = new Map<string, { status: CertStatus; vigencia: string | null; nombre: string }>();
  for (const doc of snap?.docs || []) {
    if (doc.id !== 'perfil_firma') continue;
    const companyId = doc.ref.parent.parent?.id || '';
    if (!companyId) continue;
    const d = doc.data();
    map.set(companyId, {
      status: certStatus(d),
      vigencia: iso(d.fecha_vigencia) || clean(d.fecha_vigencia) || null,
      nombre: clean(d.certificado_nombre),
    });
  }
  return map;
}

export async function sriOverview() {
  const [companies, certs, docs] = await Promise.all([listCompanies(300), certMap(), problemDocs()]);
  const rows = aggregateSri(
    companies.map((c) => ({ id: c.id, name: c.name, ruc: c.ruc, plan: c.plan, isTestAccount: c.isTestAccount })),
    certs, docs,
  );
  return {
    rows,
    totals: {
      rechazados: rows.reduce((n, r) => n + r.rechazados, 0),
      pendientes: rows.reduce((n, r) => n + r.pendientes, 0),
      errores: rows.reduce((n, r) => n + r.errores, 0),
      requiereRevision: rows.reduce((n, r) => n + r.requiereRevision, 0),
      sinCertificado: rows.filter((r) => r.cert === 'sin_certificado').length,
      certAlerta: rows.filter((r) => ['vencido', 'por_vencer', 'sin_verificar'].includes(r.cert)).length,
      recurrentes: rows.filter((r) => r.totalProblemas >= 3).length,
    },
  };
}

export async function sriCounts() {
  const { totals } = await sriOverview();
  return totals;
}

export async function sriCompanyDetail(companyId: string) {
  const db = adminDb();
  const companyRef = db.collection('companies').doc(companyId);
  const [companySnap, certSnap, ...docSnaps] = await Promise.all([
    companyRef.get(),
    companyRef.collection('config').doc('perfil_firma').get().catch(() => null),
    ...SRI_COLLECTIONS.map((c) => companyRef.collection(c).limit(200).get().catch(() => null)),
  ]);
  if (!companySnap.exists) return null;
  const raw = companySnap.data() || {};
  const cert = certSnap?.exists ? certSnap.data() || {} : null;
  const docs = SRI_COLLECTIONS.flatMap((collection, i) =>
    (docSnaps[i]?.docs || []).map((doc) => toDoc(companyId, collection, doc.id, doc.data())),
  ).sort((a, b) => String(b.fechaEmision || '').localeCompare(String(a.fechaEmision || '')));
  const problems = docs.filter((d) => !['autorizado', 'no_aplica', 'sin_enviar'].includes(d.clase));
  return {
    company: {
      id: companyId, name: clean(raw.name) || 'Empresa', legalName: clean(raw.legalName),
      ruc: clean(raw.ruc), plan: clean(raw.plan), isTestAccount: raw.isTestAccount === true,
    },
    cert: {
      status: certStatus(cert),
      vigencia: cert ? iso(cert.fecha_vigencia) || clean(cert.fecha_vigencia) || null : null,
      nombre: clean(cert?.certificado_nombre),
      propietario: clean(cert?.propietario),
      verificadoAt: cert ? iso(cert.certificado_verificado_at) : null,
    },
    problems,
    autorizados: docs.filter((d) => d.clase === 'autorizado').length,
    totalDocs: docs.length,
  };
}

async function auditCompany(companyId: string, actor: InternalActor, title: string, description: string) {
  await adminDb().collection('companies').doc(companyId).collection('auditoria').add({
    companyId, type: 'sri', action: 'sri_internal_action', title, description,
    createdBy: actor.uid, createdByEmail: actor.email, createdAt: serverTimestamp(),
  }).catch(() => undefined);
}

/**
 * Reintento seguro: NO reenvía ni firma desde aquí. Adelanta nextAttemptAt en
 * sri_retry_queue (misma forma que scheduleSriRetry de la app principal) para que
 * el cron existente reenvíe el mismo XML firmado con la misma clave de acceso.
 */
export async function retrySriDoc(actor: InternalActor, companyId: string, collection: SriCollection, docId: string, reason: string) {
  const db = adminDb();
  const docRef = db.collection('companies').doc(companyId).collection(collection).doc(docId);
  const snap = await docRef.get();
  if (!snap.exists) throw Object.assign(new Error('Comprobante no encontrado.'), { status: 404 });
  const data = snap.data() || {};
  const estado = clean(data.estadoSRI);
  if (!canRetrySri(estado)) {
    throw Object.assign(
      new Error(`Este comprobante está en estado «${estado || 'sin estado'}» y no se puede reintentar: solo los pendientes/en proceso entran a la cola. Para rechazados usa «Solicitar revisión».`),
      { status: 409 },
    );
  }
  const queueId = collection === 'facturas' ? `${companyId}__${docId}` : `${companyId}__${collection}__${docId}`;
  const queueRef = db.collection('sri_retry_queue').doc(queueId);
  const queued = await queueRef.get().catch(() => null);
  const attempts = queued?.exists ? Number(queued.data()?.attempts ?? 0) : Number(data.sriReintento?.intentos) || 0;
  const now = new Date();
  await queueRef.set({
    companyId, invoiceId: docId, collection, attempts,
    lastEstado: estado, nextAttemptAt: ts(now), lockedUntil: ts(new Date(0)),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  await docRef.set({ sriReintento: { intentos: attempts, proximo: ts(now) } }, { merge: true });
  await auditCompany(companyId, actor, 'Reintento SRI solicitado desde la app interna',
    `${SRI_COLLECTION_LABEL[collection]} ${clean(data.numero) || docId} (${estado}): reintento adelantado en la cola del SRI. Motivo: ${reason}`);
  return { status: 'reintento_programado', numero: clean(data.numero) || docId, estado };
}

/** Para rechazados/errores: no se simula corrección; queda solicitud + aviso a la empresa. */
export async function requestSriReview(actor: InternalActor, companyId: string, collection: SriCollection, docId: string, reason: string) {
  const db = adminDb();
  const docRef = db.collection('companies').doc(companyId).collection(collection).doc(docId);
  const snap = await docRef.get();
  if (!snap.exists) throw Object.assign(new Error('Comprobante no encontrado.'), { status: 404 });
  const data = snap.data() || {};
  const numero = clean(data.numero) || docId;
  const ref = await db.collection('internal_sri_requests').add({
    companyId, collection, docId, numero, estadoSRI: clean(data.estadoSRI),
    reason, status: 'pendiente', createdBy: actor.uid, createdByEmail: actor.email,
    createdAt: serverTimestamp(),
  });
  await db.collection('companies').doc(companyId).collection('notifications').add({
    title: 'Revisión de comprobante SRI',
    description: `Soporte ContabFlow revisará tu ${SRI_COLLECTION_LABEL[collection].toLowerCase()} ${numero} (estado SRI: ${clean(data.estadoSRI) || '—'}).`,
    href: '/facturacion', severity: 'warning', isActive: true, readBy: [],
    createdAt: serverTimestamp(),
  }).catch(() => undefined);
  await auditCompany(companyId, actor, 'Revisión SRI solicitada desde la app interna',
    `${SRI_COLLECTION_LABEL[collection]} ${numero} (${clean(data.estadoSRI)}): solicitud de revisión ${ref.id}. Motivo: ${reason}`);
  return { status: 'solicitud_registrada', numero, requestId: ref.id };
}

/* ---------- Impersonación solo lectura ---------- */

export const IMPERSONATION_COOKIE = 'contabflow_impersonation';

export async function startImpersonation(actor: InternalActor, companyId: string, reason: string) {
  const db = adminDb();
  const company = await db.collection('companies').doc(companyId).get();
  if (!company.exists) throw Object.assign(new Error('Empresa no encontrada.'), { status: 404 });
  const expiresAt = impersonationExpiry();
  const ref = await db.collection('internal_impersonation_sessions').add({
    uid: actor.uid, email: actor.email, role: actor.role, companyId,
    companyName: clean(company.data()?.name), reason,
    startedAt: serverTimestamp(), expiresAt: ts(expiresAt), endedAt: null,
  });
  await auditCompany(companyId, actor, 'Vista de soporte (solo lectura) iniciada',
    `${actor.email} entró a ver la empresa como soporte, solo lectura, por 30 minutos. Motivo: ${reason}`);
  return { sessionId: ref.id, expiresAt: expiresAt.toISOString() };
}

export async function endImpersonation(actor: InternalActor, sessionId: string) {
  const db = adminDb();
  const ref = db.collection('internal_impersonation_sessions').doc(sessionId);
  const snap = await ref.get().catch(() => null);
  if (!snap?.exists || clean(snap.data()?.uid) !== actor.uid) return { ended: false };
  const data = snap.data() || {};
  if (!data.endedAt) {
    await ref.update({ endedAt: serverTimestamp() });
    await auditCompany(clean(data.companyId), actor, 'Vista de soporte (solo lectura) finalizada',
      `${actor.email} salió de la vista de soporte de la empresa.`);
  }
  return { ended: true, companyId: clean(data.companyId) };
}

export async function getImpersonation(sessionId: string) {
  if (!sessionId) return null;
  const snap = await adminDb().collection('internal_impersonation_sessions').doc(sessionId).get().catch(() => null);
  if (!snap?.exists) return null;
  const d = snap.data() || {};
  return {
    id: snap.id, uid: clean(d.uid), companyId: clean(d.companyId),
    companyName: clean(d.companyName), reason: clean(d.reason),
    expiresAt: iso(d.expiresAt), endedAt: iso(d.endedAt),
  };
}

/** Datos clave de la empresa para la vista de soporte: solo lectura, sin acciones. */
export async function impersonationView(companyId: string) {
  const [detail, sri] = await Promise.all([
    getCompany360(companyId).catch(() => null),
    sriCompanyDetail(companyId).catch(() => null),
  ]);
  if (!detail) return null;
  const db = adminDb();
  const facturasSnap = await db.collection('companies').doc(companyId).collection('facturas').limit(20).get().catch(() => null);
  const facturas = (facturasSnap?.docs || [])
    .map((doc) => toDoc(companyId, 'facturas', doc.id, doc.data()))
    .sort((a, b) => String(b.fechaEmision || '').localeCompare(String(a.fechaEmision || '')))
    .slice(0, 10);
  return { detail, sri, facturas };
}
