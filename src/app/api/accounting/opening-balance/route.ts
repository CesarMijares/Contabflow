import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import {
  buildOpeningLines,
  openingEntryId,
  reviewOpeningRows,
  type OpeningAccount,
  type OpeningRowInput,
} from '@/lib/opening-balances';

const clean = (value: unknown) => String(value ?? '').trim();
const MAX_ROWS = 2000;

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw Object.assign(new Error('No autorizado.'), { status: 401 });
  }
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(
    companyId,
    decoded.uid,
    ['owner', 'admin', 'accountant', 'contador'],
    'Tu rol no permite registrar saldos iniciales.'
  );
  await requireCompanyPlan(companyId, 'trial', 'Saldos iniciales', 'registrar saldos iniciales');
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error?.code && String(error.code).match(/^(ACC|FIS)-/)) {
    return NextResponse.json({ error: String(error.message).replace(/^Error Contable: /, '') }, { status: 400 });
  }
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

/** Asiento de apertura ya registrado para un año, si existe. */
export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    const year = Number(request.nextUrl.searchParams.get('year'));
    if (!companyId || !Number.isInteger(year)) {
      return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    }
    await authorize(request, companyId);
    const snap = await adminDb.collection('companies').doc(companyId).collection('journal_entries').doc(openingEntryId(year)).get();
    const data = snap.data();
    return NextResponse.json({
      existing:
        snap.exists && data?.status === 'POSTED'
          ? { entryId: snap.id, date: clean(data.date), totals: data.totals ?? null, lineCount: Number(data.lineCount ?? 0) }
          : null,
    });
  } catch (error: any) {
    return failure(error, 'No se pudo consultar el asiento de apertura.');
  }
}

/** Valida de nuevo en el servidor y registra (o reemplaza, si se confirma) el asiento de apertura. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const year = Number(body.year);
    const date = clean(body.date) || `${year}-01-01`;
    if (!companyId || !Number.isInteger(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) !== year) {
      return NextResponse.json({ error: `La fecha debe ser del año ${year}.` }, { status: 400 });
    }
    const uid = await authorize(request, companyId);

    const rawRows = Array.isArray(body.rows) ? body.rows : [];
    if (!rawRows.length || rawRows.length > MAX_ROWS) {
      return NextResponse.json({ error: `Envía entre 1 y ${MAX_ROWS} filas.` }, { status: 400 });
    }
    const rows: OpeningRowInput[] = rawRows.map((r: any, i: number) => ({
      row: Number(r?.row) || i + 2,
      code: clean(r?.code).slice(0, 40),
      debe: Number(r?.debe ?? 0),
      haber: Number(r?.haber ?? 0),
      accountId: clean(r?.accountId) || undefined,
    }));

    const companyRef = adminDb.collection('companies').doc(companyId);
    const accountsSnap = await companyRef.collection('chart_of_accounts').get();
    const accounts: OpeningAccount[] = accountsSnap.docs.map((d) => {
      const a = d.data();
      return { id: d.id, code: clean(a.code), name: clean(a.name), type: clean(a.type), isActive: a.isActive, acceptsEntries: a.acceptsEntries };
    });
    const reviewed = reviewOpeningRows(rows, accounts);
    const rounding = accounts.find((a) => a.id === clean(body.roundingAccountId)) ?? null;
    const built = buildOpeningLines(reviewed, rounding);
    if ('error' in built) {
      return NextResponse.json({ error: built.error }, { status: 400 });
    }

    await validateFiscalRules(companyId, date, built.lines);

    const entryId = openingEntryId(year);
    const entryRef = companyRef.collection('journal_entries').doc(entryId);
    const existing = await entryRef.get();
    const existed = existing.exists && existing.data()?.status === 'POSTED';
    if (existed && body.replace !== true) {
      return NextResponse.json(
        { error: `Ya existe un asiento de apertura para ${year}. Confirma si quieres reemplazarlo.`, existingEntryId: entryId },
        { status: 409 }
      );
    }
    if (existed) {
      const oldPeriod = String(existing.data()?.date || '').slice(0, 7);
      if (oldPeriod && (await companyRef.collection('closed_periods').doc(oldPeriod).get()).exists) {
        return NextResponse.json({ error: `El asiento actual está en el período cerrado ${oldPeriod}.` }, { status: 400 });
      }
    }

    const result = await writePostedEntry(
      {
        companyId,
        date,
        description: `Asiento de apertura ${year} (saldos iniciales)`,
        reference: { module: 'apertura', operationId: String(year) },
        lines: built.lines,
      },
      uid,
      entryId
    );
    if (!existing.exists) await entryRef.set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: existed ? 'update' : 'create',
      module: 'contabilidad',
      description: `${existed ? 'Reemplazó' : 'Registró'} el asiento de apertura ${year} (${built.lines.length} líneas, ${result.metadata.totals.debe.toFixed(2)}).`,
    });

    return NextResponse.json({ success: true, entryId, replaced: existed, lineCount: built.lines.length, totals: result.metadata.totals });
  } catch (error: any) {
    return failure(error, 'No se pudo registrar el asiento de apertura.');
  }
}
