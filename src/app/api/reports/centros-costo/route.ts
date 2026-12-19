import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { costCenterReport } from '@/lib/cost-centers';
import { loadCostCenters } from '@/lib/cost-centers-admin';

/** Estado de Resultados por centro de costo en un rango de fechas. */

const clean = (value: unknown) => String(value ?? '').trim();
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await requireActiveSession(request, decoded.uid);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    const from = clean(request.nextUrl.searchParams.get('from'));
    const to = clean(request.nextUrl.searchParams.get('to'));
    if (!companyId || !isDate(from) || !isDate(to) || from > to) {
      return NextResponse.json({ error: 'Empresa y rango de fechas (desde ≤ hasta) obligatorios.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar reportes.');
    await requireCompanyPlan(companyId, 'basic', 'Centros de costo', 'consultar el reporte por centro de costo');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [accountsSnap, entriesSnap, linesSnap, { centers }] = await Promise.all([
      companyRef.collection('chart_of_accounts').get(),
      companyRef.collection('journal_entries').get(),
      companyRef.collection('journal_lines').get(),
      loadCostCenters(companyId),
    ]);
    const report = costCenterReport({
      accounts: accountsSnap.docs.map((d) => ({ id: d.id, code: clean(d.data().code), name: clean(d.data().name), type: clean(d.data().type) })),
      entries: entriesSnap.docs.map((d) => ({ id: d.id, date: clean(d.data().date), status: clean(d.data().status) || 'POSTED', reference: d.data().reference ?? null })),
      lines: linesSnap.docs.map((d) => d.data() as any),
      centers,
      from,
      to,
    });
    return NextResponse.json({ from, to, ...report });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo generar el reporte por centro de costo.') }, { status: 500 });
  }
}
