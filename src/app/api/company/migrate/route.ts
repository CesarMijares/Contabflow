import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type AccountDefaults = {
  type: string;
  nature: string;
  financialGroup: string;
};

const ACCOUNT_DEFAULTS_BY_CODE: Record<string, AccountDefaults> = {
  '1000': { type: 'ASSET', nature: 'DEBIT', financialGroup: 'CURRENT_ASSET' },
  '1100': { type: 'ASSET', nature: 'DEBIT', financialGroup: 'CURRENT_ASSET' },
  '1200': { type: 'ASSET', nature: 'DEBIT', financialGroup: 'CURRENT_ASSET' },
  '2000': { type: 'LIABILITY', nature: 'CREDIT', financialGroup: 'CURRENT_LIABILITY' },
  '3000': { type: 'EQUITY', nature: 'CREDIT', financialGroup: 'EQUITY' },
  '4000': { type: 'INCOME', nature: 'CREDIT', financialGroup: 'INCOME' },
  '5000': { type: 'EXPENSE', nature: 'DEBIT', financialGroup: 'EXPENSE' },
};

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.split('Bearer ')[1];
  const decodedToken = await adminAuth.verifyIdToken(token);
  return decodedToken.uid;
}

export async function POST(request: NextRequest) {
  try {
    const uid = await requireUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const userRef = adminDb.collection('users').doc(uid);
    const userSnap = await userRef.get();
    const userData = userSnap.data() ?? {};
    const companyIds = Array.isArray(userData.companyIds) ? userData.companyIds : [];

    let companiesChecked = 0;
    let companiesUpdated = 0;
    let accountsUpdated = 0;

    for (const companyId of companyIds) {
      const companyRef = adminDb.collection('companies').doc(String(companyId));
      const membershipSnap = await companyRef.collection('users').doc(uid).get();
      const role = String(membershipSnap.data()?.role || '');

      if (!membershipSnap.exists || !['owner', 'admin'].includes(role)) {
        continue;
      }

      companiesChecked += 1;
      const companySnap = await companyRef.get();
      if (!companySnap.exists) continue;

      const company = companySnap.data() ?? {};
      const companyPatch: Record<string, unknown> = {};

      if (!('legalName' in company)) companyPatch.legalName = '';
      if (!('ruc' in company)) companyPatch.ruc = '';
      if (!('country' in company)) companyPatch.country = 'EC';
      if (!('currency' in company)) companyPatch.currency = 'USD';
      if (!('status' in company)) companyPatch.status = 'active';
      if (!('createdBy' in company)) companyPatch.createdBy = company.ownerId || uid;
      if (!('updatedAt' in company)) companyPatch.updatedAt = FieldValue.serverTimestamp();
      if (!('updatedBy' in company)) companyPatch.updatedBy = uid;

      if (Object.keys(companyPatch).length > 0) {
        await companyRef.update(companyPatch);
        companiesUpdated += 1;
      }

      const accountsSnap = await companyRef.collection('chart_of_accounts').get();
      const batch = adminDb.batch();
      let batchHasChanges = false;

      accountsSnap.docs.forEach((accountDoc) => {
        const account = accountDoc.data();
        const defaults = ACCOUNT_DEFAULTS_BY_CODE[accountDoc.id] ?? inferAccountDefaults(account.code, account.type);
        const patch: Record<string, unknown> = {};

        if (!('type' in account)) patch.type = defaults.type;
        if (!('nature' in account)) patch.nature = defaults.nature;
        if (!('financialGroup' in account)) patch.financialGroup = defaults.financialGroup;
        if (!('acceptsEntries' in account)) patch.acceptsEntries = true;
        if (!('isActive' in account)) patch.isActive = true;
        if (!('balance' in account)) patch.balance = 0;
        if (!('companyId' in account)) patch.companyId = companyId;
        if (!('currency' in account)) patch.currency = company.currency || 'USD';
        if (!('createdBy' in account)) patch.createdBy = uid;
        if (!('updatedAt' in account)) patch.updatedAt = FieldValue.serverTimestamp();
        if (!('updatedBy' in account)) patch.updatedBy = uid;

        if (Object.keys(patch).length > 0) {
          batch.update(accountDoc.ref, patch);
          batchHasChanges = true;
          accountsUpdated += 1;
        }
      });

      if (batchHasChanges) {
        await batch.commit();
      }
    }

    return NextResponse.json({
      success: true,
      companiesChecked,
      companiesUpdated,
      accountsUpdated,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error migrando empresas:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo migrar la informacion de empresas.') },
      { status: 500 }
    );
  }
}

function inferAccountDefaults(code?: string, type?: string): AccountDefaults {
  const normalizedType = String(type || '').toUpperCase();
  const normalizedCode = String(code || '');

  if (normalizedType === 'LIABILITY' || normalizedCode.startsWith('2')) {
    return { type: 'LIABILITY', nature: 'CREDIT', financialGroup: 'CURRENT_LIABILITY' };
  }
  if (normalizedType === 'EQUITY' || normalizedCode.startsWith('3')) {
    return { type: 'EQUITY', nature: 'CREDIT', financialGroup: 'EQUITY' };
  }
  if (normalizedType === 'INCOME' || normalizedCode.startsWith('4')) {
    return { type: 'INCOME', nature: 'CREDIT', financialGroup: 'INCOME' };
  }
  if (normalizedType === 'EXPENSE' || normalizedCode.startsWith('5')) {
    return { type: 'EXPENSE', nature: 'DEBIT', financialGroup: 'EXPENSE' };
  }

  return { type: 'ASSET', nature: 'DEBIT', financialGroup: 'CURRENT_ASSET' };
}
