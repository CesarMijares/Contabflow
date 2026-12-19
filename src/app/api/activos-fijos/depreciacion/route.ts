import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { buildDepreciationRun, lastDayOfMonth } from '@/lib/fixed-assets';
import { assetsFailure, authorizeAssets, clean, loadAssets } from '@/lib/fixed-assets-admin';

/**
 * Depreciación mensual: GET vista previa, POST registra un solo asiento del mes y
 * DELETE lo revierte con un asiento contrario en la misma fecha (permite regenerarlo).
 */

const parseMonth = (value: unknown) => {
  const m = clean(value);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : null;
};

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    const month = parseMonth(request.nextUrl.searchParams.get('month'));
    if (!companyId || !month) return NextResponse.json({ error: 'Empresa y mes (AAAA-MM) obligatorios.' }, { status: 400 });
    await authorizeAssets(request, companyId, 'consultar la depreciación');
    const { assets, runs, accounts } = await loadAssets(companyId);
    const run = runs.find((r) => r.month === month && r.status === 'POSTED') ?? null;
    const built = buildDepreciationRun(assets, runs, month, accounts);
    return NextResponse.json({
      month,
      date: lastDayOfMonth(month),
      registered: run ? { entryId: run.entryId, total: run.items.reduce((s, i) => s + i.monto, 0) } : null,
      preview: 'error' in built ? null : built,
      message: 'error' in built ? built.error : null,
    });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudo calcular la depreciación.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const month = parseMonth(body.month);
    if (!companyId || !month) return NextResponse.json({ error: 'Empresa y mes (AAAA-MM) obligatorios.' }, { status: 400 });
    const uid = await authorizeAssets(request, companyId, 'registrar la depreciación');
    const { companyRef, assets, runs, accounts } = await loadAssets(companyId);
    const built = buildDepreciationRun(assets, runs, month, accounts);
    if ('error' in built) {
      return NextResponse.json({ error: built.error }, { status: runs.some((r) => r.month === month && r.status === 'POSTED') ? 409 : 400 });
    }
    const date = lastDayOfMonth(month);
    await validateFiscalRules(companyId, date, built.lines);

    const previous = runs.filter((r) => r.month === month).length;
    const entryId = previous ? `depreciacion-${month}-${previous + 1}` : `depreciacion-${month}`;
    await writePostedEntry(
      { companyId, date, description: `Depreciación de activos fijos ${month}`, reference: { module: 'depreciacion', operationId: month }, lines: built.lines },
      uid,
      entryId
    );
    await companyRef.collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await companyRef.collection('depreciaciones').doc(entryId).set({
      month,
      entryId,
      status: 'POSTED',
      items: built.items,
      total: built.total,
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'activos-fijos', description: `Registró la depreciación de ${month}: ${built.total.toFixed(2)} (${built.items.length} activos).` });
    return NextResponse.json({ success: true, entryId, total: built.total, count: built.items.length });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudo registrar la depreciación.');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const month = parseMonth(body.month);
    if (!companyId || !month) return NextResponse.json({ error: 'Empresa y mes (AAAA-MM) obligatorios.' }, { status: 400 });
    const uid = await authorizeAssets(request, companyId, 'revertir la depreciación');
    const { companyRef, runs } = await loadAssets(companyId);
    const run = runs.find((r) => r.month === month && r.status === 'POSTED');
    if (!run) return NextResponse.json({ error: `No hay depreciación vigente de ${month}.` }, { status: 404 });
    const date = lastDayOfMonth(month);
    const linesSnap = await companyRef.collection('journal_lines').where('entryId', '==', run.entryId).get();
    const reversed = linesSnap.docs.map((d) => {
      const l = d.data();
      return {
        accountId: clean(l.accountId),
        accountCode: clean(l.accountCode),
        accountName: clean(l.accountName),
        debe: Number(l.haber ?? 0),
        haber: Number(l.debe ?? 0),
        detalle: `Reverso depreciación ${month}`,
      };
    });
    await validateFiscalRules(companyId, date, reversed);
    const reversalId = `${run.entryId}-reverso`;
    await writePostedEntry(
      { companyId, date, description: `Reverso de la depreciación ${month}`, reference: { module: 'reversal', operationId: run.entryId }, lines: reversed },
      uid,
      reversalId
    );
    await companyRef.collection('journal_entries').doc(reversalId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await companyRef.collection('journal_entries').doc(run.entryId).update({ status: 'REVERSED', reversedBy: reversalId, updatedAt: FieldValue.serverTimestamp() });
    await companyRef.collection('depreciaciones').doc(run.entryId).update({ status: 'REVERSED', reversedBy: reversalId });
    await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'activos-fijos', description: `Revirtió la depreciación de ${month} (${run.entryId}).` });
    return NextResponse.json({ success: true, reversalId });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudo revertir la depreciación.');
  }
}
