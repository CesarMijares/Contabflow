import { NextRequest, NextResponse } from 'next/server';
import { clientIp, enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse } from '@/lib/http-error';
import admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { computePlanWindow, normalizeBillingPlan } from '@/lib/billing';
import { validateEcuadorRuc } from '@/lib/ecuador-ruc';

const defaultChartOfAccounts = [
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

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    let decodedToken;

    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch (error) {
      console.error('Token invalido:', error);
      return NextResponse.json({ error: 'Token invalido' }, { status: 401 });
    }

    const uid = decodedToken.uid;
    await enforceRateLimit('companyCreate', uid);
    await enforceRateLimit('companyCreateIp', clientIp(request));
    const companyData = await request.json();
    const companyName = String(companyData.companyName || '').trim();
    const legalName = String(companyData.legalName || '').trim();
    const rucValidation = validateEcuadorRuc(String(companyData.ruc || ''));
    if (!rucValidation.ok) {
      return NextResponse.json({ error: rucValidation.message }, { status: 400 });
    }

    const ruc = rucValidation.value;
    const country = String(companyData.country || 'EC').trim();
    const currency = String(companyData.currency || 'USD').trim();

    if (!companyName) {
      return NextResponse.json(
        { error: 'El nombre de la empresa es obligatorio' },
        { status: 400 }
      );
    }

    const companyRef = adminDb.collection('companies').doc();
    const companyId = companyRef.id;
    const normalizedPlan = normalizeBillingPlan(companyData.plan);
    const planWindow = computePlanWindow(normalizedPlan);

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

    return NextResponse.json({
      success: true,
      companyId,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error creando empresa:', error);
    return NextResponse.json(
      { error: error.message || 'Error al crear la empresa' },
      { status: 500 }
    );
  }
}
