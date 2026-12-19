import 'server-only';
import admin from 'firebase-admin';
import { randomBytes } from 'node:crypto';
import { adminDb, serverTimestamp } from './firebase-admin';
import { clean } from './fase1';
import { listCompanies } from './data';
import { sendContractEmail } from './email';
import {
  TEMPLATE_VERSION, contractWindow, deriveStatus, hashToken, paidWithoutContract,
  renderAddendum, renderContract, sha256, tokenExpired, TOKEN_TTL_DAYS,
  type LegalDoc, type LegalRow,
} from './legal';
import { PLAN_PRICES } from './fase2';
import type { InternalActor } from './internal-user';

/** Módulo Legal sobre Firestore: colección legal_contracts (contratos y adendas con
 *  snapshot + hash + evidencia). No existen aceptaciones previas en la app principal:
 *  todo lo registrado aquí nace de este módulo, sin inventar historial. */
const iso = (v: any): string | null => (!v ? null : typeof v.toDate === 'function' ? v.toDate().toISOString() : typeof v === 'string' ? v : null);
const ts = (d: Date) => admin.firestore.Timestamp.fromDate(d);
const COL = 'legal_contracts';

function toDoc(id: string, d: Record<string, any>): LegalDoc {
  const a = d.acceptance && typeof d.acceptance === 'object' ? d.acceptance : null;
  return {
    id, companyId: clean(d.companyId), companyName: clean(d.companyName),
    kind: d.kind === 'addendum' ? 'addendum' : 'contract',
    parentContractId: clean(d.parentContractId), title: clean(d.title), reason: clean(d.reason),
    status: clean(d.status) || 'draft', plan: clean(d.plan),
    price: Number(d.price) >= 0 && d.price !== null && d.price !== undefined ? Number(d.price) : null,
    templateVersion: clean(d.templateVersion), text: clean(d.text), hash: clean(d.hash),
    startsAt: iso(d.startsAt), endsAt: iso(d.endsAt), sentAt: iso(d.sentAt), sentTo: clean(d.sentTo),
    emailStatus: clean(d.emailStatus), createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt),
    createdByEmail: clean(d.createdByEmail),
    acceptance: a ? {
      name: clean(a.name), email: clean(a.email), channel: clean(a.channel),
      acceptedAt: iso(a.acceptedAt), ip: a.ip ? clean(a.ip) : null,
      userAgent: a.userAgent ? clean(a.userAgent) : null, recordedByEmail: clean(a.recordedByEmail),
    } : null,
  };
}

async function allDocs(limit = 500): Promise<LegalDoc[]> {
  const snap = await adminDb().collection(COL).limit(limit).get().catch(() => null);
  return (snap?.docs || []).map((d) => toDoc(d.id, d.data()))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function listLegalRows(): Promise<LegalRow[]> {
  const [companies, docs] = await Promise.all([listCompanies(300), allDocs()]);
  const now = new Date();
  return companies.map((company) => {
    const contract = docs.find((d) => d.companyId === company.id && d.kind === 'contract' && d.status !== 'void') || null;
    const status = deriveStatus(contract, now);
    return { company, contract, status, alert: paidWithoutContract(company, status, now) };
  }).sort((a, b) => Number(b.alert) - Number(a.alert) || a.company.name.localeCompare(b.company.name, 'es'));
}

export async function legalCounts() {
  const rows = await listLegalRows();
  return {
    alerts: rows.filter((r) => r.alert).length,
    expiring: rows.filter((r) => r.status === 'por_vencer').length,
    accepted: rows.filter((r) => r.status === 'accepted' || r.status === 'por_vencer').length,
  };
}

export async function getCompanyLegal(companyId: string) {
  const db = adminDb();
  const [companySnap, docs] = await Promise.all([
    db.collection('companies').doc(companyId).get(),
    allDocs(),
  ]);
  if (!companySnap.exists) return null;
  const mine = docs.filter((d) => d.companyId === companyId);
  const contract = mine.find((d) => d.kind === 'contract' && d.status !== 'void') || null;
  return {
    raw: companySnap.data() || {},
    contract,
    status: deriveStatus(contract),
    documents: mine,
    addenda: mine.filter((d) => d.kind === 'addendum'),
  };
}

export async function getLegalDoc(id: string): Promise<LegalDoc | null> {
  const snap = await adminDb().collection(COL).doc(id).get();
  return snap.exists ? toDoc(snap.id, snap.data() || {}) : null;
}

async function auditCompany(companyId: string, actor: InternalActor | null, title: string, description: string) {
  await adminDb().collection('companies').doc(companyId).collection('auditoria').add({
    companyId, type: 'legal', action: 'legal', title, description,
    createdBy: actor?.uid || 'cliente', createdByEmail: actor?.email || 'aceptación en línea',
    createdAt: serverTimestamp(),
  }).catch(() => undefined);
}

async function companyOrThrow(companyId: string) {
  const companies = await listCompanies(300);
  const company = companies.find((c) => c.id === companyId);
  if (!company) throw Object.assign(new Error('Empresa no encontrada.'), { status: 404 });
  return company;
}

export async function generateContract(actor: InternalActor, companyId: string) {
  const company = await companyOrThrow(companyId);
  const now = new Date();
  const { startsAt, endsAt } = contractWindow(company, now);
  const text = renderContract({ company, startsAt, endsAt });
  const ref = adminDb().collection(COL).doc();
  await ref.set({
    companyId, companyName: company.legalName || company.name, kind: 'contract', parentContractId: null,
    title: 'Contrato de prestación de servicios', reason: '', status: 'draft',
    plan: company.plan, price: PLAN_PRICES[company.plan] ?? 0,
    templateVersion: TEMPLATE_VERSION, text, hash: sha256(text),
    startsAt: ts(startsAt), endsAt: ts(endsAt), sentAt: null, sentTo: '', emailStatus: '',
    tokenHash: null, tokenExpiresAt: null, tokenUsedAt: null, acceptance: null,
    createdByUid: actor.uid, createdByEmail: actor.email,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), source: 'apps/admin',
  });
  await auditCompany(companyId, actor, 'Contrato generado', `Borrador de contrato (${TEMPLATE_VERSION}) generado desde la app interna. Hash ${sha256(text).slice(0, 12)}…`);
  return { id: ref.id, summary: 'Contrato generado en borrador. Envíalo al cliente para su aceptación en línea o registra una aceptación asistida.' };
}

export async function createAddendum(actor: InternalActor, companyId: string, v: { title: string; body: string; reason: string; contractId: string }) {
  const company = await companyOrThrow(companyId);
  const legal = await getCompanyLegal(companyId);
  const parent = v.contractId || legal?.contract?.id || '';
  const text = renderAddendum({ companyName: company.legalName || company.name, title: v.title, body: v.body, reason: v.reason });
  const ref = adminDb().collection(COL).doc();
  await ref.set({
    companyId, companyName: company.legalName || company.name, kind: 'addendum',
    parentContractId: parent || null, title: v.title, reason: v.reason, status: 'draft',
    plan: company.plan, price: PLAN_PRICES[company.plan] ?? 0,
    templateVersion: TEMPLATE_VERSION, text, hash: sha256(text),
    startsAt: ts(new Date()), endsAt: legal?.contract?.endsAt ? ts(new Date(legal.contract.endsAt)) : null,
    sentAt: null, sentTo: '', emailStatus: '', tokenHash: null, tokenExpiresAt: null,
    tokenUsedAt: null, acceptance: null,
    createdByUid: actor.uid, createdByEmail: actor.email,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), source: 'apps/admin',
  });
  await auditCompany(companyId, actor, 'Adenda creada', `Adenda «${v.title}» creada. Motivo: ${v.reason}`);
  return { id: ref.id, summary: 'Adenda creada en borrador. Envíala al cliente para su aceptación.' };
}

export async function sendLegalDoc(actor: InternalActor, companyId: string, contractId: string, emailInput: string) {
  const db = adminDb();
  const ref = db.collection(COL).doc(contractId);
  const snap = await ref.get();
  if (!snap.exists || clean(snap.data()?.companyId) !== companyId) throw Object.assign(new Error('Documento no encontrado.'), { status: 404 });
  const doc = toDoc(snap.id, snap.data() || {});
  if (doc.status === 'accepted') throw Object.assign(new Error('Este documento ya fue aceptado.'), { status: 409 });
  if (doc.status === 'void') throw Object.assign(new Error('Este documento está anulado.'), { status: 409 });
  const company = await companyOrThrow(companyId);
  const to = emailInput || company.ownerEmail;
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + TOKEN_TTL_DAYS * 86400000);
  const base = String(process.env.ADMIN_APP_URL || 'https://admin.iatalenthub.com').replace(/\/$/, '');
  const acceptUrl = `${base}/aceptar/${token}`;
  const email = await sendContractEmail({ to, companyName: doc.companyName, title: doc.title, acceptUrl, eventKey: `${doc.id}-${Date.now()}` });
  const sent = email.status === 'sent';
  const emailReason = (email as { reason?: string }).reason || email.status;
  await ref.update({
    status: sent ? 'sent' : doc.status === 'sent' ? 'sent' : 'draft',
    sentAt: sent ? serverTimestamp() : snap.data()?.sentAt ?? null,
    sentTo: to, emailStatus: email.status,
    tokenHash: hashToken(token), tokenExpiresAt: ts(expires), tokenUsedAt: null,
    updatedAt: serverTimestamp(),
  });
  await auditCompany(companyId, actor, sent ? 'Contrato enviado' : 'Envío de contrato fallido',
    sent ? `«${doc.title}» enviado a ${to} con enlace de aceptación (vence en ${TOKEN_TTL_DAYS} días).`
      : `No se pudo enviar «${doc.title}» a ${to || '—'}: ${emailReason}`);
  return {
    summary: sent
      ? `Documento enviado a ${to}. El enlace de aceptación vence en ${TOKEN_TTL_DAYS} días y es de un solo uso.`
      : `El correo no salió (${emailReason}). El documento queda en borrador; revisa el correo destino y reintenta.`,
    email,
  };
}

export async function manualAccept(actor: InternalActor, companyId: string, contractId: string, v: { name: string; email: string; channel: string }) {
  const db = adminDb();
  const ref = db.collection(COL).doc(contractId);
  const snap = await ref.get();
  if (!snap.exists || clean(snap.data()?.companyId) !== companyId) throw Object.assign(new Error('Documento no encontrado.'), { status: 404 });
  const doc = toDoc(snap.id, snap.data() || {});
  if (doc.status === 'accepted') throw Object.assign(new Error('Este documento ya fue aceptado.'), { status: 409 });
  if (doc.status === 'void') throw Object.assign(new Error('Este documento está anulado.'), { status: 409 });
  await ref.update({
    status: 'accepted', tokenHash: null, tokenExpiresAt: null, updatedAt: serverTimestamp(),
    acceptance: {
      name: v.name, email: v.email, channel: v.channel, acceptedAt: serverTimestamp(),
      ip: null, userAgent: null, recordedByUid: actor.uid, recordedByEmail: actor.email,
      note: 'Aceptación asistida registrada por el equipo; no es evidencia de IP del cliente.',
    },
  });
  await auditCompany(companyId, actor, 'Aceptación registrada (asistida)',
    `«${doc.title}» aceptado por ${v.name} (${v.email}) vía ${v.channel}; registro interno de ${actor.email}.`);
  return { summary: 'Aceptación asistida registrada con fecha del servidor. Queda marcada como registro interno, sin IP del cliente.' };
}

export async function voidLegalDoc(actor: InternalActor, companyId: string, contractId: string, reason: string) {
  const db = adminDb();
  const ref = db.collection(COL).doc(contractId);
  const snap = await ref.get();
  if (!snap.exists || clean(snap.data()?.companyId) !== companyId) throw Object.assign(new Error('Documento no encontrado.'), { status: 404 });
  const doc = toDoc(snap.id, snap.data() || {});
  await ref.update({ status: 'void', voidReason: reason, tokenHash: null, tokenExpiresAt: null, updatedAt: serverTimestamp() });
  await auditCompany(companyId, actor, 'Documento anulado', `«${doc.title}» anulado. Motivo: ${reason}`);
  return { summary: 'Documento anulado con motivo registrado.' };
}

/** Ruta pública: solo con token válido, sin exponer otros datos. */
export async function getByToken(token: string): Promise<{ doc: LegalDoc; state: 'ok' | 'expired' | 'used' } | null> {
  if (!token || token.length < 20) return null;
  const snap = await adminDb().collection(COL).where('tokenHash', '==', hashToken(token)).limit(1).get().catch(() => null);
  const found = snap?.docs[0];
  if (!found) return null;
  const raw = found.data();
  const doc = toDoc(found.id, raw);
  if (doc.status === 'accepted' || raw.tokenUsedAt) return { doc, state: 'used' };
  if (doc.status === 'void' || tokenExpired(iso(raw.tokenExpiresAt))) return { doc, state: 'expired' };
  return { doc, state: 'ok' };
}

export async function acceptByToken(token: string, v: { name: string; email: string }, meta: { ip: string | null; userAgent: string | null }) {
  const db = adminDb();
  const snap = await db.collection(COL).where('tokenHash', '==', hashToken(token)).limit(1).get();
  const found = snap.docs[0];
  if (!found) throw Object.assign(new Error('Enlace inválido.'), { status: 404 });
  const raw = found.data();
  if (clean(raw.status) === 'accepted' || raw.tokenUsedAt) throw Object.assign(new Error('Este enlace ya fue utilizado.'), { status: 409 });
  if (clean(raw.status) === 'void' || tokenExpired(iso(raw.tokenExpiresAt))) throw Object.assign(new Error('Este enlace venció. Pide uno nuevo a soporte@iatalenthub.com.'), { status: 410 });
  const doc = toDoc(found.id, raw);
  await found.ref.update({
    status: 'accepted', tokenUsedAt: serverTimestamp(), tokenHash: null, tokenExpiresAt: null,
    updatedAt: serverTimestamp(),
    acceptance: {
      name: v.name, email: v.email, channel: 'enlace de aceptación en línea',
      acceptedAt: serverTimestamp(), ip: meta.ip, userAgent: meta.userAgent,
      recordedByUid: null, recordedByEmail: '',
      note: 'Aceptación del cliente vía enlace con token de un solo uso.',
    },
  });
  await auditCompany(doc.companyId, null, 'Contrato aceptado en línea',
    `«${doc.title}» aceptado por ${v.name} (${v.email}) vía enlace de aceptación. Hash ${doc.hash.slice(0, 12)}…`);
  return { doc };
}
