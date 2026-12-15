import 'server-only';
import admin from 'firebase-admin';
import { adminDb, serverTimestamp } from './firebase-admin';
import { clean, isOpenTicket } from './fase1';
import { listCompanies, listTickets } from './data';
import {
  ACTION_LABELS, computeMrr, extendedExpiry, overdueCompanies, planCounts, planWindow,
  recentSignups, trialsExpiring, type BillingAction, type BillingCompany, type Plan,
} from './fase2';
import type { InternalActor } from './internal-user';

/** Fase 2 sobre el mismo modelo de la app principal: companies + billing_manual_requests /
 *  billing_transactions (pagos) + billing_audit_log (auditoría de billing existente). */
const iso = (v: any): string | null => (!v ? null : typeof v.toDate === 'function' ? v.toDate().toISOString() : typeof v === 'string' ? v : null);
const ts = (d: Date) => admin.firestore.Timestamp.fromDate(d);

export async function listBillingCompanies(limit = 300): Promise<BillingCompany[]> {
  const db = adminDb();
  const [companies, manual, txs, rawSnap] = await Promise.all([
    listCompanies(limit),
    db.collection('billing_manual_requests').limit(200).get().catch(() => null),
    db.collection('billing_transactions').limit(200).get().catch(() => null),
    db.collection('companies').limit(limit).get(),
  ]);
  const raw = new Map(rawSnap.docs.map((d) => [d.id, d.data()]));
  const last = new Map<string, { at: string; amount: number | null; source: string }>();
  const consider = (companyId: string, at: string | null, amount: unknown, source: string) => {
    if (!companyId || !at) return;
    const prev = last.get(companyId);
    if (!prev || at > prev.at) last.set(companyId, { at, amount: Number(amount) > 0 ? Number(amount) : null, source });
  };
  for (const doc of manual?.docs || []) {
    const d = doc.data();
    if (clean(d.status) === 'APPROVED') consider(clean(d.companyId), iso(d.approvedAt) || iso(d.createdAt), d.amount ?? d.requestedPlanPrice, 'manual');
  }
  for (const doc of txs?.docs || []) {
    const d = doc.data();
    const st = clean(d.status).toLowerCase();
    if (['paid', 'succeeded', 'approved', 'completed', 'success'].includes(st) || d.paidAt) {
      consider(clean(d.companyId), iso(d.paidAt) || iso(d.createdAt), d.amount ?? d.monto, clean(d.provider) || 'pasarela');
    }
  }
  return companies.map((c) => {
    const r = raw.get(c.id) || {};
    const p = last.get(c.id);
    return {
      ...c, billingSource: clean(r.billingSource), planActivatedAt: iso(r.planActivatedAt),
      courtesyUntil: iso(r.courtesyUntil), lastPaymentAt: p?.at || null,
      lastPaymentAmount: p?.amount ?? null, lastPaymentSource: p?.source || '',
    };
  });
}

export async function panelStats() {
  const [companies, tickets] = await Promise.all([listBillingCompanies(300), listTickets(200)]);
  const now = new Date();
  const open = tickets.filter(isOpenTicket);
  return {
    companies, mrr: computeMrr(companies, now), byPlan: planCounts(companies),
    trialsSoon: trialsExpiring(companies, 7, now), overdue: overdueCompanies(companies, now),
    recent: recentSignups(companies),
    openTickets: open.length, unanswered: open.filter((t) => !t.responseStartedAt).length,
    slaOverdue: open.filter((t) => t.slaResponseDueAt && !t.responseStartedAt && new Date(t.slaResponseDueAt) < now).length,
    totalCompanies: companies.filter((c) => !c.isTestAccount).length,
  };
}

export type BillingHistoryEntry = { id: string; action: string; category: string; actorEmail: string; reason: string; amount: number | null; status: string; createdAt: string | null };
export async function billingHistory(companyId: string): Promise<BillingHistoryEntry[]> {
  const snap = await adminDb().collection('billing_audit_log').where('companyId', '==', companyId).limit(100).get().catch(() => null);
  return (snap?.docs || []).map((doc) => {
    const d = doc.data();
    return {
      id: doc.id, action: clean(d.action), category: clean(d.category), actorEmail: clean(d.actorEmail),
      reason: clean(d.reason) || clean(d.adminNotes) || clean(d.rejectionReason),
      amount: Number(d.amount) > 0 ? Number(d.amount) : null, status: clean(d.status), createdAt: iso(d.createdAt),
    };
  }).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

/** Aplica la acción espejo de applyBillingPlanToUserAndCompanies: dueño + sus empresas. */
export async function applyBillingAction(actor: InternalActor, companyId: string, v: { action: BillingAction; plan: Plan; days: number; amount: number; reason: string }) {
  const db = adminDb();
  const ref = db.collection('companies').doc(companyId);
  const snap = await ref.get();
  if (!snap.exists) throw Object.assign(new Error('Empresa no encontrada.'), { status: 404 });
  const company = snap.data() || {};
  const now = new Date();
  const previous = { plan: clean(company.plan), subscriptionStatus: clean(company.subscriptionStatus), planExpiresAt: iso(company.planExpiresAt) };
  let summary = '';
  let status = 'applied';

  if (v.action === 'refund') {
    // Sin claves de Stripe/DataFast en contabflow-admin no se ejecuta en pasarela: queda registrado.
    status = 'pending_gateway';
    summary = `Reembolso de $${v.amount.toFixed(2)} registrado; pendiente de ejecutar en la pasarela (Stripe/DataFast) o por transferencia.`;
  } else {
    const payload: Record<string, unknown> = { billingSource: 'manual', updatedAt: serverTimestamp() };
    if (v.action === 'change_plan') {
      const w = planWindow(v.plan, { plan: previous.plan, planExpiresAt: previous.planExpiresAt }, now);
      Object.assign(payload, {
        plan: v.plan, subscriptionStatus: v.plan === 'trial' ? 'trialing' : 'active',
        planActivatedAt: ts(now), planExpiresAt: ts(w.expiresAt), planDurationDays: w.validityDays,
        courtesyUntil: admin.firestore.FieldValue.delete(),
      });
      summary = `Plan cambiado de ${previous.plan || '—'} a ${v.plan}; vence ${w.expiresAt.toISOString().slice(0, 10)}${w.stacked ? ' (días sumados a la vigencia actual)' : ''}.`;
    } else if (v.action === 'extend_trial') {
      const exp = extendedExpiry(previous.planExpiresAt, v.days, now);
      Object.assign(payload, { planExpiresAt: ts(exp), ...(previous.plan === 'trial' ? { subscriptionStatus: 'trialing' } : {}) });
      summary = `Prueba/vigencia extendida ${v.days} días; nuevo vencimiento ${exp.toISOString().slice(0, 10)}.`;
    } else {
      const exp = extendedExpiry(previous.plan === v.plan ? previous.planExpiresAt : null, v.days, now);
      Object.assign(payload, {
        plan: v.plan, subscriptionStatus: 'active', planActivatedAt: ts(now),
        planExpiresAt: ts(exp), planDurationDays: v.days, courtesyUntil: ts(exp),
      });
      summary = `Cortesía ${v.plan} por ${v.days} días sin cobro; vence ${exp.toISOString().slice(0, 10)}. No suma al MRR.`;
    }
    const batch = db.batch();
    const ownerId = clean(company.ownerId);
    const touched = new Set<string>([companyId]);
    if (ownerId) {
      batch.set(db.collection('users').doc(ownerId), payload, { merge: true });
      const owned = await db.collection('companies').where('ownerId', '==', ownerId).get();
      owned.docs.forEach((d) => { touched.add(d.id); batch.set(d.ref, { ...payload, cancelacion: admin.firestore.FieldValue.delete() }, { merge: true }); });
    }
    if (!ownerId) batch.set(ref, payload, { merge: true });
    await batch.commit();
    summary += ` Aplicado a ${touched.size} empresa(s) del dueño y su usuario, como hace la app principal.`;
  }

  const entry = {
    category: 'INTERNAL', action: v.action.toUpperCase(), actorEmail: actor.email, actorUid: actor.uid,
    companyId, companyName: clean(company.name), userId: clean(company.ownerId) || null,
    previousPlan: previous.plan || null, nextPlan: v.action === 'refund' || v.action === 'extend_trial' ? previous.plan || null : v.plan,
    days: v.days || null, amount: v.action === 'refund' ? v.amount : null, status,
    reason: v.reason, summary, source: 'apps/admin', createdAt: serverTimestamp(),
  };
  await db.collection('billing_audit_log').add(entry);
  await ref.collection('auditoria').add({
    companyId, type: 'billing', action: v.action, title: ACTION_LABELS[v.action],
    description: `${summary} Motivo: ${v.reason}`,
    createdBy: actor.uid, createdByEmail: actor.email, createdAt: serverTimestamp(),
  }).catch(() => undefined);
  return { summary, status };
}
