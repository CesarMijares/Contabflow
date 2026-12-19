import { countsInBooks } from '@/lib/fiscal-year-close';
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { withChartNames } from '@/lib/financial-statements';

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar reportes contables.');
    await requireCompanyPlan(companyId, 'trial', 'Balance de Comprobacion', 'consultar reportes contables');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [entriesSnap, linesSnap, accountsSnap] = await Promise.all([
      companyRef.collection('journal_entries').get(),
      companyRef.collection('journal_lines').get(),
      companyRef.collection('chart_of_accounts').get(),
    ]);
    const accounts = accountsSnap.docs.map((item) => ({
      id: item.id,
      code: String(item.data().code ?? ''),
      name: String(item.data().name ?? ''),
    }));
    const lines = withChartNames(
      linesSnap.docs.map((item) => item.data() as { entryId: string; accountId?: string; accountCode?: string; accountName?: string; debe?: number; haber?: number }),
      accounts
    );
    const postedEntryIds = new Set(
      entriesSnap.docs
        .filter((entryDoc) => countsInBooks(entryDoc.data().status))
        .map((entryDoc) => entryDoc.id)
    );

    const grouped = new Map<string, { codigo: string; cuenta: string; debe: number; haber: number }>();

    for (const line of lines) {
      if (!postedEntryIds.has(line.entryId)) continue;
      const key = line.accountId || line.accountCode;
      if (!key) continue;

      const current = grouped.get(key) ?? {
        codigo: line.accountCode || key,
        cuenta: line.accountName || 'Cuenta sin nombre',
        debe: 0,
        haber: 0,
      };

      current.debe += numberValue(line.debe);
      current.haber += numberValue(line.haber);
      grouped.set(key, current);
    }

    const rows = Array.from(grouped.values()).sort((a, b) =>
      a.codigo.localeCompare(b.codigo, 'es')
    );
    const totalDebe = rows.reduce((sum, item) => sum + item.debe, 0);
    const totalHaber = rows.reduce((sum, item) => sum + item.haber, 0);

    return NextResponse.json({
      rows,
      totalDebe,
      totalHaber,
      diferencia: totalDebe - totalHaber,
      isBalanced: Math.abs(totalDebe - totalHaber) < 0.001,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar el balance de comprobacion.') },
      { status: 500 }
    );
  }
}
