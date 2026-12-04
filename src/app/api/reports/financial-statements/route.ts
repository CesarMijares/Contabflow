import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  computeFinancialStatements,
  type FirestoreAccount,
  type JournalEntry,
  type JournalLine,
} from '@/lib/financial-statements';

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const reportDate = String(request.nextUrl.searchParams.get('reportDate') || '').trim();

    if (!companyId || !reportDate) {
      return NextResponse.json({ error: 'companyId y reportDate son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar estados financieros.');
    await requireCompanyPlan(companyId, 'basic', 'Estados Financieros', 'consultar estados financieros');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [accountsSnap, entriesSnap, linesSnap] = await Promise.all([
      companyRef.collection('chart_of_accounts').get(),
      companyRef.collection('journal_entries').get(),
      companyRef.collection('journal_lines').get(),
    ]);

    const accounts = accountsSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<FirestoreAccount, 'id'>),
    }));
    const journalEntries = entriesSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<JournalEntry, 'id'>),
    }));
    const journalLines = linesSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<JournalLine, 'id'>),
    }));

    return NextResponse.json(
      computeFinancialStatements({ accounts, journalEntries, journalLines, reportDate })
    );
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar estados financieros.') },
      { status: 500 }
    );
  }
}
