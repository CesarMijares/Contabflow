import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { authorizeTaxForms, loadF103, taxFormsFailure } from '@/lib/f103-rdep-admin';
import { ensurePayrollAccounts, paymentAccounts, paymentAccountsWithDefaults } from '@/lib/payroll-admin';
import { httpError, parsePeriod } from '@/lib/payroll-http';
import { round2 } from '@/lib/f103-rdep';
import { recordUsage } from '@/lib/usage-admin';

/**
 * Formulario 103 (ítem 44). GET: resumen del mes desde los comprobantes, la nómina y las compras.
 * POST accion=declarar: guarda la foto declarada y el número de formulario del SRI.
 * POST accion=pagar: asiento Debe retenciones por enterar / Haber caja o bancos.
 * POST accion=anular-pago: asiento contrario. POST accion=reabrir: vuelve a «por declarar» (sin pago).
 */

const clean = (v: unknown) => String(v ?? '').trim();
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const companyId = clean(sp.get('companyId'));
    const periodo = parsePeriod(sp.get('periodo'));
    if (!companyId || !periodo) return NextResponse.json({ error: 'Empresa y periodo (AAAA-MM) obligatorios.' }, { status: 400 });
    await authorizeTaxForms(request, companyId, 'ver el formulario 103');
    const [data, pago] = await Promise.all([loadF103(companyId, periodo.year, periodo.month), paymentAccountsWithDefaults(companyId)]);
    return NextResponse.json({ ...data, ...pago });
  } catch (error: any) {
    return taxFormsFailure(error, 'No se pudo calcular el formulario 103.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const periodo = parsePeriod(body.periodo);
    if (!companyId || !periodo) return NextResponse.json({ error: 'Empresa y periodo (AAAA-MM) obligatorios.' }, { status: 400 });
    const uid = await authorizeTaxForms(request, companyId, 'declarar el formulario 103');
    const id = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`;
    const ref = adminDb.collection('companies').doc(companyId).collection('declaraciones_103').doc(id);
    const actual = (await ref.get()).data() ?? {};
    const accion = clean(body.accion);

    if (accion === 'declarar') {
      if (actual.estado === 'declarado') throw httpError(409, `El 103 de ${id} ya está declarado.`);
      const numero = clean(body.numeroFormulario).replace(/\s/g, '');
      const fecha = clean(body.fecha);
      if (!/^\d{6,20}$/.test(numero)) throw httpError(400, 'Escribe el número de formulario (serial) que te dio el SRI.');
      if (!FECHA.test(fecha)) throw httpError(400, 'La fecha de declaración es obligatoria.');
      const data = await loadF103(companyId, periodo.year, periodo.month);
      await ref.set({
        periodo: id,
        estado: 'declarado',
        numeroFormulario: numero,
        fechaDeclaracion: fecha,
        rows: data.rows,
        totales: data.totals,
        pago: null,
        declaradoAt: FieldValue.serverTimestamp(),
        declaradoPor: uid,
      });
      await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'tributos', description: `Marcó declarado el 103 de ${id} (formulario ${numero}, retenido ${data.totals.retenido.toFixed(2)}).` });
      await recordUsage(companyId, 'declaracion_103');
      return NextResponse.json({ success: true });
    }

    if (accion === 'reabrir') {
      if (actual.estado !== 'declarado') throw httpError(409, 'El formulario no está declarado.');
      if (actual.pago?.entryId && !actual.pago?.anulado) throw httpError(409, 'Anula primero el pago registrado.');
      await ref.set({ estado: 'por_declarar', reabiertoAt: FieldValue.serverTimestamp(), reabiertoPor: uid }, { merge: true });
      await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'tributos', description: `Reabrió el 103 de ${id}.` });
      return NextResponse.json({ success: true });
    }

    if (accion === 'pagar') {
      if (actual.estado !== 'declarado') throw httpError(409, 'Marca primero el formulario como declarado.');
      if (actual.pago?.entryId && !actual.pago?.anulado) throw httpError(409, `El pago del 103 de ${id} ya está registrado.`);
      const fecha = clean(body.fecha);
      if (!FECHA.test(fecha)) throw httpError(400, 'La fecha de pago es obligatoria.');
      const cuenta = (await paymentAccounts(companyId)).find((c) => c.id === clean(body.cuentaId));
      if (!cuenta) throw httpError(400, 'Elige una cuenta de caja o bancos.');
      const compras = round2(Number(actual.totales?.retencionesCompras ?? 0));
      const dependencia = round2(Number(actual.totales?.dependencia ?? 0));
      const total = round2(compras + dependencia);
      if (total <= 0) throw httpError(400, 'El formulario no tiene valores retenidos por pagar.');
      const data = await loadF103(companyId, periodo.year, periodo.month);
      const lines: any[] = [];
      if (compras > 0) {
        if (!data.accounts.renta) throw httpError(400, 'Falta la cuenta «Retenciones en la fuente de renta por enterar».');
        lines.push({ accountId: data.accounts.renta.id, accountCode: data.accounts.renta.code, accountName: data.accounts.renta.name, debe: compras, haber: 0, detalle: `Pago 103 ${id} · retenciones a proveedores` });
      }
      if (dependencia > 0) {
        const dep = data.accounts.dependencia ?? (await ensurePayrollAccounts(companyId, uid, ['retencionIr'])).retencionIr;
        lines.push({ accountId: dep.id, accountCode: dep.code, accountName: dep.name, debe: dependencia, haber: 0, detalle: `Pago 103 ${id} · relación de dependencia` });
      }
      lines.push({ accountId: cuenta.id, accountCode: cuenta.code, accountName: cuenta.name, debe: 0, haber: total, detalle: `Pago 103 ${id} · formulario ${actual.numeroFormulario}` });
      await validateFiscalRules(companyId, fecha, lines);
      const n = actual.pago?.anulado ? Number(actual.pago?.n ?? 1) + 1 : 1;
      const entryId = n > 1 ? `f103-${id}-pago-${n}` : `f103-${id}-pago`;
      await writePostedEntry({ companyId, date: fecha, description: `Pago del formulario 103 de ${id}`, reference: { module: 'f103-pago', operationId: id }, lines }, uid, entryId);
      await adminDb.collection('companies').doc(companyId).collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
      await ref.set({ pago: { entryId, fecha, cuentaId: cuenta.id, monto: total, n, anulado: false } }, { merge: true });
      await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'tesoreria', description: `Pagó el 103 de ${id}: ${total.toFixed(2)} desde ${cuenta.code} (${entryId}).` });
      return NextResponse.json({ success: true, entryId, monto: total });
    }

    if (accion === 'anular-pago') {
      const pago = actual.pago;
      if (!pago?.entryId || pago.anulado) throw httpError(404, 'No hay un pago vigente.');
      const companyRef = adminDb.collection('companies').doc(companyId);
      const linesSnap = await companyRef.collection('journal_lines').where('entryId', '==', pago.entryId).get();
      const reversed = linesSnap.docs.map((d) => {
        const l = d.data();
        return { accountId: clean(l.accountId), accountCode: clean(l.accountCode), accountName: clean(l.accountName), debe: Number(l.haber ?? 0), haber: Number(l.debe ?? 0), detalle: `Anulación del pago del 103 ${id}` };
      });
      await validateFiscalRules(companyId, pago.fecha, reversed);
      const reversalId = `${pago.entryId}-reverso`;
      await writePostedEntry({ companyId, date: pago.fecha, description: `Anulación del pago del 103 de ${id}`, reference: { module: 'reversal', operationId: pago.entryId }, lines: reversed }, uid, reversalId);
      await companyRef.collection('journal_entries').doc(reversalId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
      await companyRef.collection('journal_entries').doc(pago.entryId).update({ status: 'REVERSED', reversedBy: reversalId, updatedAt: FieldValue.serverTimestamp() });
      await ref.set({ pago: { ...pago, anulado: true, reversalId } }, { merge: true });
      await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'tesoreria', description: `Anuló el pago del 103 de ${id} (${pago.entryId}).` });
      return NextResponse.json({ success: true, reversalId });
    }

    throw httpError(400, 'Acción no válida.');
  } catch (error: any) {
    return taxFormsFailure(error, 'No se pudo completar la acción del formulario 103.');
  }
}
