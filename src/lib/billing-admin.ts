import admin from 'firebase-admin';
import { adminDb } from '@/lib/firebase-admin';
import { computePlanWindow, type BillingPlan } from '@/lib/billing';

export type BillingSource = 'manual' | 'stripe' | 'datafast';

export function buildBillingPlanPayload(
  plan: BillingPlan,
  subscriptionStatus: string,
  billingSource: BillingSource
) {
  const planWindow = computePlanWindow(plan);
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
  const { planWindow, payload } = buildBillingPlanPayload(requestedPlan, subscriptionStatus, billingSource);
  const userPayload = { ...payload, ...extraUserPayload };
  const companyPayload = { ...payload, ...extraCompanyPayload };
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
  return planWindow;
}
