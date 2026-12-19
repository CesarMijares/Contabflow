import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import {
  CLOSING_MODULE,
  buildClosingLines,
  computeYearClose,
  suggestEquityAccount,
  type CloseAccount,
  type CloseEntry,
  type CloseLine,
} from '@/lib/fiscal-year-close';

/**
 * Cierre del ejercicio (ítem 38): GET vista previa, POST registra el asiento de cierre
 * y DELETE lo revierte con un asiento contrario en la misma fecha (nada se borra).
 */

const clean = (value: unknown) => String(value ?? '').trim();

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite cerrar el ejercicio.');
  await requireCompanyPlan(companyId, 'trial', 'Periodos', 'cerrar el ejercicio');
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error?.code && /^(ACC|FIS)-/.test(String(error.code))) {
    return NextResponse.json({ error: String(error.message).replace(/^Error Contable: /, '') }, { status: 400 });
  }
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

async function load(companyId: string, year: number) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const [accountsSnap, entriesSnap, linesSnap] = await Promise.all([
    companyRef.collection('chart_of_accounts').get(),
    companyRef.collection('journal_entries').get(),
    companyRef.collection('journal_lines').get(),
  ]);
  const accounts: CloseAccount[] = accountsSnap.docs.map((d) => {
    const a = d.data();
    return { id: d.id, code: clean(a.code), name: clean(a.name), type: clean(a.type), acceptsEntries: a.acceptsEntries, isActive: a.isActive };
  });
  const entries: (CloseEntry & { createdBy?: string; createdAt?: any })[] = entriesSnap.docs.map((d) => {
    const e = d.data();
    return { id: d.id, date: clean(e.date), status: clean(e.status) || 'POSTED', reference: e.reference ?? null, createdBy: e.createdBy, createdAt: e.createdAt };
  });
  const lines: CloseLine[] = linesSnap.docs.map((d) => {
    const l = d.data();
    return { entryId: clean(l.entryId), accountId: clean(l.accountId), accountCode: clean(l.accountCode), debe: l.debe, haber: l.haber };
  });
  return { companyRef, accounts, entries, lines, close: computeYearClose({ accounts, entries, lines, year }) };
}

const parseYear = (value: unknown) => {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
};

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    const year = parseYear(request.nextUrl.searchParams.get('year'));
    if (!companyId || !year) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    await authorize(request, companyId);
    const { companyRef, accounts, entries, lines, close } = await load(companyId, year);
    const decemberClosed = (await companyRef.collection('closed_periods').doc(`${year}-12`).get()).exists;
    const suggested = suggestEquityAccount(accounts, close.netIncome);
    const totalsByEntry = new Map<string, number>();
    for (const l of lines) totalsByEntry.set(l.entryId, (totalsByEntry.get(l.entryId) ?? 0) + Number(l.debe ?? 0));

    return NextResponse.json({
      year,
      date: close.date,
      incomes: close.incomes,
      expenses: close.expenses,
      netIncome: close.netIncome,
      checks: { ...close.checks, decemberClosed },
      rows: close.rows.map((r) => ({ accountId: r.account.id, code: r.account.code, name: r.account.name, type: r.account.type, net: r.net })),
      equityAccounts: accounts
        .filter((a) => a.type === 'EQUITY' && a.acceptsEntries !== false && a.isActive !== false)
        .map((a) => ({ id: a.id, code: a.code, name: a.name })),
      suggestedEquityId: suggested?.id ?? null,
      activeClosing: close.activeClosing ? { entryId: close.activeClosing.id, date: close.activeClosing.date } : null,
      history: close.history
        .map((e) => {
          const full = entries.find((x) => x.id === e.id);
          const resultLine = lines.find((l) => l.entryId === e.id && accounts.find((a) => a.id === l.accountId)?.type === 'EQUITY');
          return {
            entryId: e.id,
            year: Number(e.reference?.operationId),
            date: e.date,
            status: e.status,
            netIncome: resultLine ? Number(resultLine.haber ?? 0) - Number(resultLine.debe ?? 0) : 0,
            createdAt: full?.createdAt?.toDate?.()?.toISOString?.() ?? null,
          };
        })
        .sort((a, b) => b.year - a.year || String(b.entryId).localeCompare(String(a.entryId))),
    });
  } catch (error: any) {
    return failure(error, 'No se pudo preparar el cierre del ejercicio.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const year = parseYear(body.year);
    if (!companyId || !year) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId);
    const { companyRef, accounts, entries, close } = await load(companyId, year);

    if (close.activeClosing) {
      return NextResponse.json({ error: `El ejercicio ${year} ya está cerrado (${close.activeClosing.id}). Revierte el cierre antes de volver a cerrarlo.` }, { status: 409 });
    }
    if (close.checks.drafts > 0) {
      return NextResponse.json({ error: `Hay ${close.checks.drafts} asiento(s) en borrador en ${year}. Contabilízalos o elimínalos antes de cerrar.` }, { status: 400 });
    }
    if (Math.abs(close.checks.trialDifference) >= 0.01) {
      return NextResponse.json({ error: `El balance de comprobación no cuadra (diferencia ${close.checks.trialDifference.toFixed(2)}).` }, { status: 400 });
    }
    const equity = accounts.find((a) => a.id === clean(body.equityAccountId));
    if (!equity) return NextResponse.json({ error: 'Elige la cuenta de patrimonio que recibe el resultado.' }, { status: 400 });
    const built = buildClosingLines(close, equity);
    if ('error' in built) return NextResponse.json({ error: built.error }, { status: 400 });

    await validateFiscalRules(companyId, close.date, built.lines);

    const previous = entries.filter((e) => e.reference?.module === CLOSING_MODULE && e.reference.operationId === String(year)).length;
    const entryId = previous ? `cierre-${year}-${previous + 1}` : `cierre-${year}`;
    const result = await writePostedEntry(
      {
        companyId,
        date: close.date,
        description: `Cierre del ejercicio ${year}`,
        reference: { module: CLOSING_MODULE, operationId: String(year) },
        lines: built.lines,
      },
      uid,
      entryId
    );
    await companyRef.collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp(), closing: true }, { merge: true });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'create',
      module: 'contabilidad',
      description: `Cerró el ejercicio ${year}: ${close.netIncome >= 0 ? 'utilidad' : 'pérdida'} de ${Math.abs(close.netIncome).toFixed(2)} a ${equity.code} (${entryId}).`,
    });

    return NextResponse.json({ success: true, entryId, netIncome: close.netIncome, lineCount: built.lines.length, totals: result.metadata.totals });
  } catch (error: any) {
    return failure(error, 'No se pudo registrar el cierre del ejercicio.');
  }
}

/** Revierte el cierre: asiento contrario con la misma fecha y el original queda como revertido. */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const year = parseYear(body.year);
    if (!companyId || !year) return NextResponse.json({ error: 'Empresa y año obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId);
    const { companyRef, close } = await load(companyId, year);
    if (!close.activeClosing) return NextResponse.json({ error: `El ejercicio ${year} no tiene un cierre vigente.` }, { status: 404 });

    const originalId = close.activeClosing.id;
    const linesSnap = await companyRef.collection('journal_lines').where('entryId', '==', originalId).get();
    const reversed = linesSnap.docs.map((d) => {
      const l = d.data();
      return {
        accountId: clean(l.accountId),
        accountCode: clean(l.accountCode),
        accountName: clean(l.accountName),
        debe: Number(l.haber ?? 0),
        haber: Number(l.debe ?? 0),
        detalle: `Reverso del cierre ${year}`,
      };
    });
    await validateFiscalRules(companyId, close.date, reversed);

    const reversalId = `${originalId}-reverso`;
    await writePostedEntry(
      {
        companyId,
        date: close.date,
        description: `Reverso del cierre del ejercicio ${year}`,
        reference: { module: 'reversal', operationId: originalId },
        lines: reversed,
      },
      uid,
      reversalId
    );
    await companyRef.collection('journal_entries').doc(reversalId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await companyRef.collection('journal_entries').doc(originalId).update({ status: 'REVERSED', reversedBy: reversalId, updatedAt: FieldValue.serverTimestamp() });

    await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'contabilidad', description: `Revirtió el cierre del ejercicio ${year} (${originalId}).` });
    return NextResponse.json({ success: true, reversalId });
  } catch (error: any) {
    return failure(error, 'No se pudo revertir el cierre del ejercicio.');
  }
}
