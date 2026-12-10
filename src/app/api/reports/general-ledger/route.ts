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

type LedgerLine = {
  id: string;
  entryId: string;
  accountId?: string;
  accountCode?: string;
  accountName?: string;
  debe?: number;
  haber?: number;
};

type LedgerEntry = {
  id: string;
  date?: string;
  description?: string;
  status?: string;
};

function buildLedgerAccounts(lines: LedgerLine[]) {
  const grouped = new Map<
    string,
    { codigo: string; nombre: string; saldoInicial: number; movimientos: number; saldoFinal: number; status: string }
  >();

  for (const line of lines) {
    const key = line.accountId || line.accountCode;
    if (!key) continue;

    const current = grouped.get(key) ?? {
      codigo: line.accountCode || key,
      nombre: line.accountName || 'Cuenta sin nombre',
      saldoInicial: 0,
      movimientos: 0,
      saldoFinal: 0,
      status: 'Activo',
    };

    current.movimientos += 1;
    current.saldoFinal += numberValue(line.debe) - numberValue(line.haber);
    grouped.set(key, current);
  }

  return Array.from(grouped.values()).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es'));
}

function buildLedgerDetail(codigo: string, lines: LedgerLine[], entries: LedgerEntry[]) {
  const entryMap = new Map(entries.map((entry) => [entry.id, entry]));
  const accountLines = lines
    .filter((line) => line.accountId === codigo || line.accountCode === codigo)
    .map((line) => {
      const entry = entryMap.get(line.entryId);
      return {
        fecha: entry?.date || '',
        ref: line.entryId,
        descripcion: entry?.description || line.accountName || 'Movimiento contable',
        debe: numberValue(line.debe),
        haber: numberValue(line.haber),
      };
    })
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));

  let runningBalance = 0;
  const movimientos = accountLines.map((line) => {
    runningBalance += line.debe - line.haber;
    return {
      ...line,
      saldo: runningBalance,
    };
  });

  const totalDebe = movimientos.reduce((sum, item) => sum + item.debe, 0);
  const totalHaber = movimientos.reduce((sum, item) => sum + item.haber, 0);
  const cuentaNombre =
    lines.find((line) => line.accountId === codigo || line.accountCode === codigo)?.accountName ||
    'Cuenta sin nombre';

  return {
    cuenta: {
      codigo,
      nombre: cuentaNombre,
      status: 'Activa',
    },
    movimientos,
    totalDebe,
    totalHaber,
    saldoFinal: totalDebe - totalHaber,
    debeItems: movimientos.filter((item) => item.debe > 0),
    haberItems: movimientos.filter((item) => item.haber > 0),
  };
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const accountCode = String(request.nextUrl.searchParams.get('accountCode') || '').trim();

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar libro mayor.');
    await requireCompanyPlan(companyId, 'trial', 'Libro Mayor', 'consultar libro mayor');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [linesSnap, entriesSnap, accountsSnap] = await Promise.all([
      companyRef.collection('journal_lines').get(),
      companyRef.collection('journal_entries').get(),
      companyRef.collection('chart_of_accounts').get(),
    ]);

    const accounts = accountsSnap.docs.map((item) => ({
      id: item.id,
      code: String(item.data().code ?? ''),
      name: String(item.data().name ?? ''),
    }));
    const lines = withChartNames(
      linesSnap.docs.map((item) => ({
        id: item.id,
        ...(item.data() as Omit<LedgerLine, 'id'>),
      })),
      accounts
    );
    const entries = entriesSnap.docs.map((item) => ({
      id: item.id,
      ...(item.data() as Omit<LedgerEntry, 'id'>),
    })).filter((entry) => countsInBooks(entry.status));
    const postedEntryIds = new Set(entries.map((entry) => entry.id));
    const postedLines = lines.filter((line) => postedEntryIds.has(line.entryId));

    if (accountCode) {
      return NextResponse.json({ detail: buildLedgerDetail(accountCode, postedLines, entries) });
    }

    return NextResponse.json({ accounts: buildLedgerAccounts(postedLines) });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar el libro mayor.') },
      { status: 500 }
    );
  }
}
