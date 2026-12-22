import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { applyCostCentersAdmin } from '@/lib/cost-centers-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { authorizePayroll, httpError, parsePeriod, payrollFailure } from '@/lib/payroll-http';
import { buildRol, ensurePayrollAccounts, paymentAccountsWithDefaults, pendingBenefits, periodLabel } from '@/lib/payroll-admin';
import { PAYROLL_MODULE, buildPayrollEntry, lastDayOf, patronalTotal, sanitizeNovedades, validatePayroll } from '@/lib/payroll';
import { recordUsage } from '@/lib/usage-admin';

/**
 * Nómina (ítem 43). GET: rol del mes (aprobado o borrador), fichas, saldos de décimos y cuentas
 * de pago. PUT: guarda las novedades del borrador. POST: aprueba y contabiliza. DELETE: anula la
 * aprobación con un asiento contrario (solo si no hay pagos ni roles posteriores aprobados).
 */

const clean = (v: unknown) => String(v ?? '').trim();

async function input(request: NextRequest, fromQuery = false) {
  if (fromQuery) {
    const sp = request.nextUrl.searchParams;
    return { companyId: clean(sp.get('companyId')), periodo: parsePeriod(sp.get('periodo')), body: {} as any };
  }
  const body = await request.json().catch(() => ({}));
  return { companyId: clean(body.companyId), periodo: parsePeriod(body.periodo), body };
}

export async function GET(request: NextRequest) {
  try {
    const { companyId, periodo } = await input(request, true);
    if (!companyId || !periodo) return NextResponse.json({ error: 'Empresa y periodo (AAAA-MM) obligatorios.' }, { status: 400 });
    await authorizePayroll(request, companyId, 'ver la nómina');
    const rol = await buildRol(companyId, periodo.year, periodo.month);
    const [pendientes, pago, companySnap] = await Promise.all([
      pendingBenefits(companyId, rol.roles),
      paymentAccountsWithDefaults(companyId),
      adminDb.collection('companies').doc(companyId).get(),
    ]);
    const empresa = companySnap.data() ?? {};
    return NextResponse.json({
      periodo: rol.id,
      empresa: { nombre: clean(empresa.legalName || empresa.companyName || empresa.name), ruc: clean(empresa.ruc) },
      label: periodLabel(periodo.year, periodo.month),
      approved: rol.approved,
      journalEntryId: rol.stored?.journalEntryId ?? null,
      pagos: rol.stored?.pagos ?? {},
      novedades: rol.stored?.novedades ?? {},
      params: { ...rol.params, patronalTotal: patronalTotal(rol.params) },
      region: rol.config.region,
      parametros: rol.config.parametros,
      lines: rol.lines,
      totals: rol.totals,
      employees: rol.employees,
      roles: rol.roles.map((r) => ({ id: r.id, status: r.status })).sort((a, b) => b.id.localeCompare(a.id)),
      pendientes: [...pendientes.entries()]
        .map(([id, v]) => ({ id, ...v }))
        .filter((p) => p.decimoTercero > 0.004 || p.decimoCuarto > 0.004),
      ...pago,
    });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudo cargar la nómina.');
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { companyId, periodo, body } = await input(request);
    if (!companyId || !periodo) return NextResponse.json({ error: 'Empresa y periodo (AAAA-MM) obligatorios.' }, { status: 400 });
    const uid = await authorizePayroll(request, companyId, 'editar la nómina');
    const id = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`;
    const ref = adminDb.collection('companies').doc(companyId).collection('roles_pago').doc(id);
    const current = (await ref.get()).data();
    if (current?.status === 'aprobado') throw httpError(409, 'El rol ya está aprobado. Anula la aprobación para cambiar novedades.');
    const raw = body.novedades && typeof body.novedades === 'object' ? body.novedades : {};
    const novedades: Record<string, unknown> = {};
    for (const [empId, nov] of Object.entries(raw).slice(0, 500)) {
      const n = sanitizeNovedades(nov);
      if (Object.keys(n).length) novedades[clean(empId)] = n;
    }
    await ref.set({ year: periodo.year, month: periodo.month, status: 'borrador', novedades, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid }, { merge: false });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudieron guardar las novedades.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const { companyId, periodo } = await input(request);
    if (!companyId || !periodo) return NextResponse.json({ error: 'Empresa y periodo (AAAA-MM) obligatorios.' }, { status: 400 });
    const uid = await authorizePayroll(request, companyId, 'aprobar la nómina');
    const rol = await buildRol(companyId, periodo.year, periodo.month);
    if (rol.approved) throw httpError(409, `El rol de ${periodLabel(periodo.year, periodo.month)} ya está aprobado.`);
    const posterior = rol.roles.find((r) => r.status === 'aprobado' && r.year === periodo.year && r.month > periodo.month);
    if (posterior) {
      throw httpError(409, `Ya está aprobado el rol de ${periodLabel(posterior.year, posterior.month)}: los roles del año se aprueban en orden porque la retención de IR se acumula.`);
    }
    const invalid = validatePayroll(rol.lines);
    if (invalid) throw httpError(400, invalid);

    const accounts = await ensurePayrollAccounts(companyId, uid);
    const label = periodLabel(periodo.year, periodo.month);
    const lines = await applyCostCentersAdmin(companyId, buildPayrollEntry(rol.lines, accounts, label));
    const date = lastDayOf(periodo.year, periodo.month);
    await validateFiscalRules(companyId, date, lines);

    const companyRef = adminDb.collection('companies').doc(companyId);
    let entryId = `nomina-${rol.id}`;
    for (let n = 2; (await companyRef.collection('journal_entries').doc(entryId).get()).exists; n++) entryId = `nomina-${rol.id}-${n}`;

    const ref = companyRef.collection('roles_pago').doc(rol.id);
    if ((await ref.get()).data()?.status === 'aprobado') throw httpError(409, `El rol de ${label} ya está aprobado.`);
    const result = await writePostedEntry(
      { companyId, date, description: `Rol de pagos de ${label}`, reference: { module: PAYROLL_MODULE, operationId: rol.id }, lines },
      uid,
      entryId
    );
    await companyRef.collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await ref.set(
      {
        year: periodo.year,
        month: periodo.month,
        status: 'aprobado',
        novedades: rol.stored?.novedades ?? {},
        lines: rol.lines,
        totals: rol.totals,
        params: { ...rol.params },
        journalEntryId: entryId,
        pagos: {},
        approvedAt: FieldValue.serverTimestamp(),
        approvedBy: uid,
      },
      { merge: true }
    );
    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'create',
      module: 'contabilidad',
      description: `Aprobó el rol de ${label}: ${rol.lines.length} empleados, neto ${rol.totals.neto.toFixed(2)}, IESS ${rol.totals.iessPorPagar.toFixed(2)} (${entryId}).`,
    });
    await recordUsage(companyId, 'nomina_aprobada');
    return NextResponse.json({ success: true, entryId, totals: rol.totals, entryTotals: result.metadata.totals });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudo aprobar el rol.');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { companyId, periodo } = await input(request);
    if (!companyId || !periodo) return NextResponse.json({ error: 'Empresa y periodo (AAAA-MM) obligatorios.' }, { status: 400 });
    const uid = await authorizePayroll(request, companyId, 'anular la aprobación de la nómina');
    const rol = await buildRol(companyId, periodo.year, periodo.month);
    const label = periodLabel(periodo.year, periodo.month);
    if (!rol.approved || !rol.stored?.journalEntryId) throw httpError(404, `El rol de ${label} no está aprobado.`);
    if (Object.keys(rol.stored.pagos ?? {}).length) throw httpError(409, 'El rol ya tiene pagos registrados: no se puede anular la aprobación.');
    const posterior = rol.roles.find((r) => r.status === 'aprobado' && r.year === periodo.year && r.month > periodo.month);
    if (posterior) throw httpError(409, `Primero anula el rol de ${periodLabel(posterior.year, posterior.month)}: su retención de IR depende de este.`);
    const pagosDecimos = await adminDb.collection('companies').doc(companyId).collection('nomina_pagos').where('roles', 'array-contains', rol.id).limit(1).get();
    if (!pagosDecimos.empty) throw httpError(409, 'Hay décimos pagados que incluyen este rol: no se puede anular la aprobación.');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const originalId = rol.stored.journalEntryId;
    const date = lastDayOf(periodo.year, periodo.month);
    const linesSnap = await companyRef.collection('journal_lines').where('entryId', '==', originalId).get();
    const reversed = linesSnap.docs.map((d) => {
      const l = d.data();
      return {
        accountId: clean(l.accountId),
        accountCode: clean(l.accountCode),
        accountName: clean(l.accountName),
        debe: Number(l.haber ?? 0),
        haber: Number(l.debe ?? 0),
        detalle: `Anulación del rol de ${label}`,
        ...(l.centroCostoId ? { centroCostoId: clean(l.centroCostoId) } : {}),
      };
    });
    await validateFiscalRules(companyId, date, reversed);
    const reversalId = `${originalId}-reverso`;
    await writePostedEntry(
      { companyId, date, description: `Anulación del rol de pagos de ${label}`, reference: { module: 'reversal', operationId: originalId }, lines: reversed },
      uid,
      reversalId
    );
    await companyRef.collection('journal_entries').doc(reversalId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await companyRef.collection('journal_entries').doc(originalId).update({ status: 'REVERSED', reversedBy: reversalId, updatedAt: FieldValue.serverTimestamp() });
    await companyRef.collection('roles_pago').doc(rol.id).set(
      {
        year: periodo.year,
        month: periodo.month,
        status: 'borrador',
        novedades: rol.stored.novedades ?? {},
        lines: FieldValue.delete(),
        totals: FieldValue.delete(),
        params: FieldValue.delete(),
        journalEntryId: null,
        pagos: {},
        revertedAt: FieldValue.serverTimestamp(),
        revertedBy: uid,
      },
      { merge: true }
    );
    await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'contabilidad', description: `Anuló la aprobación del rol de ${label} (${originalId}).` });
    return NextResponse.json({ success: true, reversalId });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudo anular la aprobación.');
  }
}
