import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { cuentasRef } from '@/lib/money-accounts-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { pairIsValid, summarize, type BankMovement, type BookMovement, type Pair } from '@/lib/bank-reconciliation';

/**
 * Conciliación bancaria (ítem 39). GET: cuentas, saldo y movimientos de libros pendientes de
 * conciliar del mes; POST: cierra la conciliación del mes (todo explicado); DELETE: la reabre.
 */

const clean = (value: unknown) => String(value ?? '').trim();
const round2 = (n: number) => Math.round(n * 100) / 100;
const MAX_MOVEMENTS = 3000;
const CARRY_DAYS = 62;

const parseMonth = (value: unknown) => {
  const m = clean(value);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null;
};
const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const shiftDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

async function authorize(request: NextRequest, companyId: string, action: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action}.`);
  await requireCompanyPlan(companyId, 'pro', 'Conciliación bancaria', action, 'conciliacion');
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

/** Saldo de la cuenta al fin de mes y movimientos que aún no se concilian (incluye en tránsito de meses previos). */
async function loadBooks(companyId: string, accountId: string, month: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const end = monthEnd(month);
  const from = shiftDays(`${month}-01`, -CARRY_DAYS);
  const [linesSnap, entriesSnap, recSnap] = await Promise.all([
    companyRef.collection('journal_lines').where('accountId', '==', accountId).get(),
    companyRef.collection('journal_entries').get(),
    companyRef.collection('conciliaciones').where('accountId', '==', accountId).get(),
  ]);
  const entries = new Map(entriesSnap.docs.map((d) => [d.id, d.data()]));
  const reconciled = new Set<string>();
  const history = recSnap.docs.map((d) => d.data());
  for (const rec of history) if (rec.month !== month) for (const id of rec.matchedLineIds ?? []) reconciled.add(id);

  let bookBalance = 0;
  const candidates: BookMovement[] = [];
  for (const d of linesSnap.docs) {
    const line = d.data();
    const entry = entries.get(clean(line.entryId));
    const status = clean(entry?.status) || 'POSTED';
    const date = clean(entry?.date);
    // Un asiento revertido cuenta: su reverso es otro asiento que lo anula.
    if (!entry || !['POSTED', 'REVERSED'].includes(status) || !date || date > end) continue;
    const amount = round2(Number(line.debe ?? 0) - Number(line.haber ?? 0));
    bookBalance += amount;
    if (date >= from && !reconciled.has(d.id) && Math.abs(amount) >= 0.005) {
      candidates.push({ lineId: d.id, entryId: clean(line.entryId), date, description: clean(entry.description) || clean(line.detalle), amount });
    }
  }
  candidates.sort((a, b) => a.date.localeCompare(b.date));
  return { companyRef, bookBalance: round2(bookBalance), candidates, history };
}

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await authorize(request, companyId, 'consultar la conciliación bancaria');
    const accountsSnap = await adminDb.collection('companies').doc(companyId).collection('chart_of_accounts').get();
    // O-26: los bancos registrados van primero, se llamen como se llamen.
    const bancos = new Set((await cuentasRef(companyId).get()).docs.map((d) => d.data()).filter((c) => c.tipo === 'banco' && c.activa).map((c) => String(c.accountId)));
    const accounts = accountsSnap.docs
      .map((d) => ({ id: d.id, code: clean(d.data().code), name: clean(d.data().name), type: clean(d.data().type), acceptsEntries: d.data().acceptsEntries, isActive: d.data().isActive }))
      .filter((a) => a.acceptsEntries !== false && a.isActive !== false);
    const bankAccounts = accounts
      .filter((a) => a.type === 'ASSET')
      .map((a) => ({ id: a.id, code: a.code, name: a.name, likelyBank: bancos.has(a.id) || /banco|bank|cta\.? ?cte|cuenta corriente|ahorro/i.test(a.name) }));

    const accountId = clean(request.nextUrl.searchParams.get('accountId'));
    const month = parseMonth(request.nextUrl.searchParams.get('month'));
    if (!accountId || !month) return NextResponse.json({ bankAccounts, counterAccounts: accounts });
    if (!bankAccounts.some((a) => a.id === accountId)) return NextResponse.json({ error: 'La cuenta bancaria debe ser de activo.' }, { status: 400 });

    const { bookBalance, candidates, history } = await loadBooks(companyId, accountId, month);
    const closed = history.find((r) => r.month === month) ?? null;
    return NextResponse.json({
      bankAccounts,
      counterAccounts: accounts,
      month,
      monthEnd: monthEnd(month),
      bookBalance,
      bookMovements: closed ? [] : candidates,
      closed: closed
        ? { bankBalance: closed.bankBalance, bookBalance: closed.bookBalance, inTransit: closed.inTransit, fileName: closed.fileName, matched: (closed.matchedLineIds ?? []).length, closedAt: closed.closedAt?.toDate?.()?.toISOString?.() ?? null }
        : null,
      history: history
        .map((r) => ({ month: r.month, bankBalance: r.bankBalance, inTransit: r.inTransit, matched: (r.matchedLineIds ?? []).length }))
        .sort((a, b) => b.month.localeCompare(a.month)),
    });
  } catch (error: any) {
    return failure(error, 'No se pudo cargar la conciliación.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const accountId = clean(body.accountId);
    const month = parseMonth(body.month);
    if (!companyId || !accountId || !month) return NextResponse.json({ error: 'Empresa, cuenta y mes obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId, 'cerrar la conciliación bancaria');

    const movements: BankMovement[] = (Array.isArray(body.movements) ? body.movements : []).slice(0, MAX_MOVEMENTS + 1).map((m: any) => ({
      row: Number(m?.row),
      date: clean(m?.date),
      concept: clean(m?.concept).slice(0, 160),
      document: clean(m?.document).slice(0, 40),
      amount: round2(Number(m?.amount)),
      balance: m?.balance === null || m?.balance === undefined ? null : round2(Number(m.balance)),
    }));
    if (!movements.length || movements.length > MAX_MOVEMENTS) return NextResponse.json({ error: `El estado de cuenta debe tener entre 1 y ${MAX_MOVEMENTS} movimientos.` }, { status: 400 });
    if (movements.some((m) => !Number.isInteger(m.row) || !Number.isFinite(m.amount) || !/^\d{4}-\d{2}-\d{2}$/.test(m.date))) {
      return NextResponse.json({ error: 'Hay movimientos inválidos en el estado de cuenta.' }, { status: 400 });
    }
    const bankBalance = round2(Number(body.bankBalance));
    if (!Number.isFinite(bankBalance)) return NextResponse.json({ error: 'Falta el saldo final según el banco.' }, { status: 400 });

    const { companyRef, bookBalance, candidates, history } = await loadBooks(companyId, accountId, month);
    if (history.some((r) => r.month === month)) return NextResponse.json({ error: `La conciliación de ${month} ya está cerrada.` }, { status: 409 });

    const pairs: Pair[] = (Array.isArray(body.pairs) ? body.pairs : []).map((p: any) => ({
      bankRow: Number(p?.bankRow),
      lineIds: Array.isArray(p?.lineIds) ? p.lineIds.map(clean) : [],
      kind: p?.kind === 'manual' ? 'manual' : 'auto',
    }));
    const usedRows = new Set<number>();
    const usedLines = new Set<string>();
    for (const pair of pairs) {
      if (usedRows.has(pair.bankRow) || pair.lineIds.some((id) => usedLines.has(id))) {
        return NextResponse.json({ error: 'Un movimiento está emparejado dos veces.' }, { status: 400 });
      }
      if (!pairIsValid(pair, movements, candidates)) {
        return NextResponse.json({ error: `La fila ${pair.bankRow} está emparejada con movimientos que no existen, ya se conciliaron o no suman lo mismo.` }, { status: 400 });
      }
      usedRows.add(pair.bankRow);
      pair.lineIds.forEach((id) => usedLines.add(id));
    }

    const summary = summarize({ bank: movements, book: candidates, pairs, bankBalance, bookBalance });
    if (summary.bankOnly.length) {
      return NextResponse.json({ error: `Quedan ${summary.bankOnly.length} movimiento(s) del banco sin asiento. Regístralos o emparéjalos antes de cerrar.` }, { status: 400 });
    }
    if (Math.abs(summary.unexplained) >= 0.01) {
      return NextResponse.json({ error: `Diferencia sin explicar de ${summary.unexplained.toFixed(2)}: revisa el saldo final del banco.` }, { status: 400 });
    }

    await companyRef.collection('conciliaciones').doc(`${accountId}_${month}`).set({
      accountId,
      month,
      status: 'CLOSED',
      fileName: clean(body.fileName).slice(0, 120),
      bankBalance,
      bookBalance,
      inTransit: summary.inTransit,
      matchedLineIds: [...usedLines],
      transitLineIds: summary.bookOnly.map((l) => l.lineId),
      movementsCount: movements.length,
      pairs: pairs.map((p) => ({ bankRow: p.bankRow, lineIds: p.lineIds, kind: p.kind })),
      closedBy: uid,
      closedAt: FieldValue.serverTimestamp(),
    });
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'conciliacion', description: `Cerró la conciliación de ${month} (${pairs.length} movimientos, en tránsito ${summary.inTransit.toFixed(2)}).` });
    return NextResponse.json({ success: true, matched: pairs.length, inTransit: summary.inTransit });
  } catch (error: any) {
    return failure(error, 'No se pudo cerrar la conciliación.');
  }
}

/** Reabre la conciliación de un mes; solo la última cerrada de esa cuenta. */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const accountId = clean(body.accountId);
    const month = parseMonth(body.month);
    if (!companyId || !accountId || !month) return NextResponse.json({ error: 'Empresa, cuenta y mes obligatorios.' }, { status: 400 });
    const uid = await authorize(request, companyId, 'reabrir la conciliación bancaria');
    const ref = adminDb.collection('companies').doc(companyId).collection('conciliaciones');
    const snap = await ref.where('accountId', '==', accountId).get();
    const months = snap.docs.map((d) => clean(d.data().month)).sort();
    if (!months.includes(month)) return NextResponse.json({ error: `La conciliación de ${month} no está cerrada.` }, { status: 404 });
    if (months[months.length - 1] !== month) return NextResponse.json({ error: `Reabre primero ${months[months.length - 1]}: solo se reabre la última.` }, { status: 409 });
    await ref.doc(`${accountId}_${month}`).delete();
    await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'conciliacion', description: `Reabrió la conciliación de ${month}.` });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return failure(error, 'No se pudo reabrir la conciliación.');
  }
}
