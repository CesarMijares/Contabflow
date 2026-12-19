import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { authorizePayroll, httpError, parsePeriod, payrollFailure } from '@/lib/payroll-http';
import { ensurePayrollAccounts, loadRoles, paymentAccounts, pendingBenefits, periodLabel } from '@/lib/payroll-admin';
import { round2 } from '@/lib/payroll';

/**
 * Pagos de nómina desde Tesorería (ítem 43):
 * - netos: Debe Sueldos por pagar / Haber caja o banco (una vez por rol aprobado).
 * - iess: Debe IESS por pagar / Haber caja o banco (una vez por rol aprobado).
 * - decimoTercero / decimoCuarto: paga el saldo acumulado de los empleados elegidos.
 */

const clean = (v: unknown) => String(v ?? '').trim();
const CONCEPTOS = ['netos', 'iess', 'decimoTercero', 'decimoCuarto'] as const;
type Concepto = (typeof CONCEPTOS)[number];
const NOMBRE: Record<Concepto, string> = { netos: 'sueldos netos', iess: 'planilla del IESS', decimoTercero: 'décimo tercer sueldo', decimoCuarto: 'décimo cuarto sueldo' };

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const concepto = clean(body.concepto) as Concepto;
    const fecha = clean(body.fecha);
    const cuentaId = clean(body.cuentaId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await authorizePayroll(request, companyId, 'pagar la nómina');
    if (!CONCEPTOS.includes(concepto)) throw httpError(400, 'Concepto de pago no válido.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw httpError(400, 'La fecha de pago es obligatoria.');
    const cuenta = (await paymentAccounts(companyId)).find((c) => c.id === cuentaId);
    if (!cuenta) throw httpError(400, 'Elige una cuenta de caja o bancos.');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const roles = await loadRoles(companyId);

    if (concepto === 'netos' || concepto === 'iess') {
      const periodo = parsePeriod(body.periodo);
      if (!periodo) throw httpError(400, 'Periodo (AAAA-MM) obligatorio.');
      const id = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`;
      const rol = roles.find((r) => r.id === id);
      const label = periodLabel(periodo.year, periodo.month);
      if (!rol || rol.status !== 'aprobado' || !rol.lines) throw httpError(409, `Aprueba primero el rol de ${label}.`);
      if (rol.pagos?.[concepto]) throw httpError(409, `El pago de ${NOMBRE[concepto]} de ${label} ya está registrado.`);
      const totals = rol.lines.reduce(
        (acc, l) => ({
          neto: round2(acc.neto + Number(l.neto ?? 0)),
          iess: round2(acc.iess + Number(l.aportePersonal ?? 0) + Number(l.aportePatronal ?? 0) + Number(l.fondosReservaIess ?? 0)),
        }),
        { neto: 0, iess: 0 }
      );
      const monto = concepto === 'netos' ? totals.neto : totals.iess;
      if (monto <= 0) throw httpError(400, 'No hay valor por pagar.');
      if (fecha < `${id}-01`) throw httpError(400, 'La fecha de pago no puede ser anterior al mes del rol.');
      const acc = await ensurePayrollAccounts(companyId, uid, [concepto === 'netos' ? 'sueldosPagar' : 'iess']);
      const debit = concepto === 'netos' ? acc.sueldosPagar : acc.iess;
      const lines = [
        { accountId: debit.id, accountCode: debit.code, accountName: debit.name, debe: monto, haber: 0, detalle: `Pago de ${NOMBRE[concepto]} ${label}` },
        { accountId: cuenta.id, accountCode: cuenta.code, accountName: cuenta.name, debe: 0, haber: monto, detalle: `Pago de ${NOMBRE[concepto]} ${label}` },
      ];
      await validateFiscalRules(companyId, fecha, lines);
      const entryId = `nomina-${id}-pago-${concepto}`;
      const ref = companyRef.collection('roles_pago').doc(id);
      if ((await ref.get()).data()?.pagos?.[concepto]) throw httpError(409, `El pago de ${NOMBRE[concepto]} de ${label} ya está registrado.`);
      await writePostedEntry(
        { companyId, date: fecha, description: `Pago de ${NOMBRE[concepto]} · rol de ${label}`, reference: { module: 'nomina-pago', operationId: `${id}:${concepto}` }, lines },
        uid,
        entryId
      );
      await companyRef.collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
      await ref.set({ pagos: { [concepto]: { entryId, fecha, cuentaId: cuenta.id, monto } } }, { merge: true });
      await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'tesoreria', description: `Pagó ${NOMBRE[concepto]} del rol de ${label}: ${monto.toFixed(2)} desde ${cuenta.code} (${entryId}).` });
      return NextResponse.json({ success: true, entryId, monto });
    }

    // Décimos acumulados
    const pendientes = await pendingBenefits(companyId, roles);
    const pedidos: string[] = Array.isArray(body.empleadoIds) ? body.empleadoIds.map(clean).filter(Boolean) : [...pendientes.keys()];
    const empleados = pedidos
      .map((id) => ({ id, nombre: pendientes.get(id)?.nombre ?? '', monto: round2(pendientes.get(id)?.[concepto] ?? 0) }))
      .filter((e) => e.monto > 0);
    if (!empleados.length) throw httpError(400, `No hay ${NOMBRE[concepto]} acumulado por pagar a los empleados elegidos.`);
    const monto = round2(empleados.reduce((s, e) => s + e.monto, 0));
    const acc = await ensurePayrollAccounts(companyId, uid, [concepto === 'decimoTercero' ? 'decimoTerceroPagar' : 'decimoCuartoPagar']);
    const debit = concepto === 'decimoTercero' ? acc.decimoTerceroPagar : acc.decimoCuartoPagar;
    const lines = [
      { accountId: debit.id, accountCode: debit.code, accountName: debit.name, debe: monto, haber: 0, detalle: `Pago de ${NOMBRE[concepto]} (${empleados.length} empleados)` },
      { accountId: cuenta.id, accountCode: cuenta.code, accountName: cuenta.name, debe: 0, haber: monto, detalle: `Pago de ${NOMBRE[concepto]}` },
    ];
    await validateFiscalRules(companyId, fecha, lines);
    const pagoRef = companyRef.collection('nomina_pagos').doc();
    const entryId = `nomina-pago-${pagoRef.id}`;
    await writePostedEntry(
      { companyId, date: fecha, description: `Pago de ${NOMBRE[concepto]} acumulado`, reference: { module: 'nomina-pago', operationId: pagoRef.id }, lines },
      uid,
      entryId
    );
    await companyRef.collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await pagoRef.set({
      concepto,
      fecha,
      cuentaId: cuenta.id,
      monto,
      empleados,
      roles: roles.filter((r) => r.status === 'aprobado').map((r) => r.id),
      entryId,
      status: 'registrado',
      createdAt: FieldValue.serverTimestamp(),
      createdBy: uid,
    });
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'tesoreria', description: `Pagó ${NOMBRE[concepto]} acumulado a ${empleados.length} empleados: ${monto.toFixed(2)} (${entryId}).` });
    return NextResponse.json({ success: true, entryId, monto, empleados });
  } catch (error: any) {
    return payrollFailure(error, 'No se pudo registrar el pago.');
  }
}
