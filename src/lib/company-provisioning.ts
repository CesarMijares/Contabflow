import admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { computePlanWindow, normalizeBillingPlan } from '@/lib/billing';

/**
 * Alta de una empresa con su dueño: documento de empresa, membresía owner, plan de cuentas
 * base y perfil del usuario. La usan POST /api/company/create y el script de cuentas de prueba.
 */
export const defaultChartOfAccounts = [
  {
    code: '1000',
    name: 'Efectivo',
    type: 'ASSET',
    nature: 'DEBIT',
    financialGroup: 'CURRENT_ASSET',
    parentId: null,
  },
  {
    code: '1100',
    name: 'Bancos',
    type: 'ASSET',
    nature: 'DEBIT',
    financialGroup: 'CURRENT_ASSET',
    parentId: null,
  },
  {
    code: '1200',
    name: 'Cuentas por Cobrar',
    type: 'ASSET',
    nature: 'DEBIT',
    financialGroup: 'CURRENT_ASSET',
    parentId: null,
  },
  {
    code: '2000',
    name: 'Cuentas por Pagar',
    type: 'LIABILITY',
    nature: 'CREDIT',
    financialGroup: 'CURRENT_LIABILITY',
    parentId: null,
  },
  {
    code: '3000',
    name: 'Capital',
    type: 'EQUITY',
    nature: 'CREDIT',
    financialGroup: 'EQUITY',
    parentId: null,
  },
  {
    code: '4000',
    name: 'Ingresos',
    type: 'INCOME',
    nature: 'CREDIT',
    financialGroup: 'INCOME',
    parentId: null,
  },
  {
    code: '5000',
    name: 'Gastos',
    type: 'EXPENSE',
    nature: 'DEBIT',
    financialGroup: 'EXPENSE',
    parentId: null,
  },
];


export type ProvisionCompanyInput = {
  uid: string;
  companyName: string;
  legalName?: string;
  ruc: string;
  country?: string;
  currency?: string;
  plan?: string;
  /** Fecha de vencimiento distinta a la del plan (solo cuentas de prueba). */
  planExpiresAt?: Date;
  /** Marca la empresa como cuenta de prueba (excluirla de métricas y cobros). */
  isTestAccount?: boolean;
};

export async function provisionCompany(input: ProvisionCompanyInput) {
  const { uid } = input;
  const companyName = input.companyName.trim();
  const legalName = (input.legalName || '').trim();
  const ruc = input.ruc;
  const country = (input.country || 'EC').trim();
  const currency = (input.currency || 'USD').trim();
  const companyRef = adminDb.collection('companies').doc();
  const companyId = companyRef.id;
  const normalizedPlan = normalizeBillingPlan(input.plan);
  const baseWindow = computePlanWindow(normalizedPlan);
  const planWindow = input.planExpiresAt ? { ...baseWindow, expiresAt: input.planExpiresAt } : baseWindow;

  await companyRef.set({
    id: companyId,
    name: companyName,
    legalName,
    country,
    currency,
    plan: normalizedPlan,
    subscriptionStatus: normalizedPlan !== 'trial' ? 'active' : 'trialing',
    planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
    planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
    planDurationDays: planWindow.validityDays,
    ruc,
    ownerId: uid,
    status: 'active',
    createdAt: FieldValue.serverTimestamp(),
    createdBy: uid,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: uid,
    ...(input.isTestAccount ? { isTestAccount: true } : {}),
  });

  await companyRef.collection('users').doc(uid).set({
    role: 'owner',
    joinedAt: FieldValue.serverTimestamp(),
  });

  const batch = adminDb.batch();

  for (const account of defaultChartOfAccounts) {
    const accountRef = companyRef.collection('chart_of_accounts').doc(account.code);
    batch.set(accountRef, {
      code: account.code,
      name: account.name,
      type: account.type,
      nature: account.nature,
      financialGroup: account.financialGroup,
      parentId: account.parentId,
      balance: 0,
      currency,
      isActive: true,
      acceptsEntries: true,
      companyId,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: uid,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: uid,
    });
  }

  await batch.commit();

  const userRef = adminDb.collection('users').doc(uid);
  await userRef.update({
    companyIds: FieldValue.arrayUnion(companyId),
    activeCompanyId: companyId,
    role: 'owner',
    plan: normalizedPlan,
    subscriptionStatus: normalizedPlan !== 'trial' ? 'active' : 'trialing',
    planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
    planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
    planDurationDays: planWindow.validityDays,
    wizard: FieldValue.delete(),
  });

  return { companyId, plan: normalizedPlan, planExpiresAt: planWindow.expiresAt };
}
