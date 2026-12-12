import admin from 'firebase-admin';
import { adminDb } from '@/lib/firebase-admin';
import { computePlanWindow, type BillingPlan } from '@/lib/billing';
import { recordUsage } from '@/lib/usage-admin';

export type BillingSource = 'manual' | 'stripe' | 'datafast';

export function buildBillingPlanPayload(
  plan: BillingPlan,
  subscriptionStatus: string,
  billingSource: BillingSource,
  current?: { plan?: unknown; planExpiresAt?: unknown } | null
) {
  const planWindow = computePlanWindow(plan, new Date(), current);
  const payload = {
    plan,
    subscriptionStatus,
    billingSource,
    planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
    planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
    planDurationDays: planWindow.validityDays,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  return { planWindow, payload };
}

export async function applyBillingPlanToUserAndCompanies({
  userId,
  requestedPlan,
  subscriptionStatus,
  billingSource,
  targetCompanyId,
  extraUserPayload = {},
  extraCompanyPayload = {},
}: {
  userId: string;
  requestedPlan: BillingPlan;
  subscriptionStatus: string;
  billingSource: BillingSource;
  targetCompanyId?: string | null;
  extraUserPayload?: Record<string, unknown>;
  extraCompanyPayload?: Record<string, unknown>;
}) {
  // La vigencia actual se toma de la empresa que paga (o del usuario si no hay empresa).
  const currentRef = targetCompanyId
    ? adminDb.collection('companies').doc(targetCompanyId)
    : userId
      ? adminDb.collection('users').doc(userId)
      : null;
  const current = currentRef ? ((await currentRef.get()).data() ?? null) : null;
  const { planWindow, payload } = buildBillingPlanPayload(requestedPlan, subscriptionStatus, billingSource, current);
  const userPayload = { ...payload, ...extraUserPayload };
  // Un pago confirmado anula una cancelación pendiente.
  const companyPayload = { ...payload, cancelacion: admin.firestore.FieldValue.delete(), ...extraCompanyPayload };
  const batch = adminDb.batch();
  const touchedCompanies = new Set<string>();

  if (userId) {
    batch.set(adminDb.collection('users').doc(userId), userPayload, { merge: true });

    const companiesQuery = await adminDb
      .collection('companies')
      .where('ownerId', '==', userId)
      .get();

    companiesQuery.docs.forEach((companyDoc) => {
      touchedCompanies.add(companyDoc.id);
      batch.set(companyDoc.ref, companyPayload, { merge: true });
    });
  }

  if (targetCompanyId && !touchedCompanies.has(targetCompanyId)) {
    batch.set(adminDb.collection('companies').doc(targetCompanyId), companyPayload, { merge: true });
  }

  await batch.commit();
  if (requestedPlan !== 'trial' && subscriptionStatus === 'active') {
    for (const companyId of touchedCompanies) await recordUsage(companyId, 'pago');
    if (targetCompanyId && !touchedCompanies.has(targetCompanyId)) await recordUsage(targetCompanyId, 'pago');
  }
  return planWindow;
}
