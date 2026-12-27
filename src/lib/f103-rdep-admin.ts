/**
 * Formulario 103 y RDEP (ítem 44): lectura de Firestore y autorización.
 * - companies/{id}/declaraciones_103/{YYYY-MM}: estado (declarado, número de formulario, pago).
 */
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { getByIds, whereIn } from '@/lib/firestore-batches';
import { fechaVencimiento, novenoDigito } from '@/lib/tax-calendar';
import { buildF103, buildRdep, round2, type RdepPago } from '@/lib/f103-rdep';
import { RDEP_SCHEMA, buildRdepXml } from '@/lib/rdep-xml';
import { listEmployees, loadPayrollConfig, loadRoles } from '@/lib/payroll-admin';
import { lastDayOf } from '@/lib/payroll';
import { isOpeningDocument } from '@/lib/opening-documents';

/** Formularios 103 y RDEP: dueño, administrador o contador, con plan Pro. */
export async function authorizeTaxForms(request: NextRequest, companyId: string, action: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action}.`);
  await requireCompanyPlan(companyId, 'pro', 'Módulos tributarios', action);
  return decoded.uid;
}

export function taxFormsFailure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error?.code && /^(ACC|FIS)-/.test(String(error.code))) {
    return NextResponse.json({ error: String(error.message).replace(/^Error Contable: /, '') }, { status: 400 });
  }
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

const clean = (v: unknown) => String(v ?? '').trim();
const company = (companyId: string) => adminDb.collection('companies').doc(companyId);

/** Cuentas de retenciones de renta por enterar (compras) y de relación de dependencia (nómina). */
export async function withholdingAccounts(companyId: string) {
  const snap = await company(companyId).collection('chart_of_accounts').get();
  const all = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  const pick = (systemKey: string, id: string) => all.find((a) => a.systemKey === systemKey && a.isActive !== false) ?? all.find((a) => a.id === id);
  const renta = pick('retencion_renta', 'retenciones_renta');
  const dependencia = pick('nomina_retencion_ir', 'nomina_retencion_ir');
  const toAcc = (a: any) => (a ? { id: String(a.id), code: String(a.code ?? ''), name: String(a.name ?? '') } : null);
  return { renta: toAcc(renta), dependencia: toAcc(dependencia) };
}

/** Saldo acreedor de cuentas al cierre de una fecha (asientos contabilizados o revertidos con su reverso). */
async function creditBalance(companyId: string, accountIds: string[], hasta: string) {
  if (!accountIds.length) return 0;
  const ref = company(companyId);
  const lines = await whereIn(ref.collection('journal_lines'), 'accountId', accountIds);
  const entries = await getByIds(
    ref.collection('journal_entries'),
    lines.map((l) => clean(l.data().entryId))
  );
  const ok = new Map(entries.map((e) => [e.id, e.data() ?? {}]));
  let saldo = 0;
  for (const l of lines) {
    const d = l.data();
    const e = ok.get(clean(d.entryId));
    if (!e || !['POSTED', 'REVERSED'].includes(clean(e.status)) || clean(e.date) > hasta) continue;
    saldo += Number(d.haber ?? 0) - Number(d.debe ?? 0);
  }
  return round2(saldo);
}

export async function loadF103(companyId: string, year: number, month: number) {
  const periodo = `${year}-${String(month).padStart(2, '0')}`;
  const desde = `${periodo}-01`;
  const hasta = lastDayOf(year, month);
  const ref = company(companyId);
  const [companySnap, firmaSnap, retSnap, comprasSnap, rolSnap, declSnap, accounts] = await Promise.all([
    ref.get(),
    ref.collection('config').doc('perfil_firma').get(),
    ref.collection('retenciones').where('fechaEmision', '>=', desde).where('fechaEmision', '<=', hasta).get(),
    ref.collection('compras').where('fecha', '>=', desde).where('fecha', '<=', hasta).get(),
    ref.collection('roles_pago').doc(periodo).get(),
    ref.collection('declaraciones_103').doc(periodo).get(),
    withholdingAccounts(companyId),
  ]);
  const comprasMes = comprasSnap.docs.filter((d) => !isOpeningDocument(d.data())).map((d) => ({ id: d.id, ...(d.data() as any) }));
  // Período por pago/crédito en cuenta (art. 50 LRTI): una retención de una compra del mes puede
  // emitirse el mes siguiente, y una emitida en el mes puede ser de una compra anterior. Se traen
  // también las retenciones de las compras del mes y la fecha de la compra vinculada a cada una.
  const retPorCompra = await whereIn(
    ref.collection('retenciones'),
    'compraId',
    comprasMes.map((c) => c.id)
  );
  const retById = new Map<string, any>();
  for (const d of [...retSnap.docs, ...retPorCompra]) retById.set(d.id, { id: d.id, ...(d.data() as any) });
  const fechaCompra = new Map(comprasMes.map((c) => [c.id, clean(c.fecha)]));
  const comprasFaltantes = [...retById.values()].map((r) => clean(r.compraId)).filter((id) => id && !fechaCompra.has(id));
  for (const d of await getByIds(ref.collection('compras'), comprasFaltantes)) {
    fechaCompra.set(d.id, clean((d.data() as any)?.fecha));
  }
  const retenciones = [...retById.values()].map((r) => ({
    ...r,
    fechaPagoCredito: (r.compraId && fechaCompra.get(clean(r.compraId))) || null,
  }));
  // Causal 332 verificable: pagos a proveedor de las compras del mes sin retención (tarjeta).
  const sinRetencionIds = comprasMes
    .filter((c) => !clean(c.estado).toLowerCase().includes('anulad') && !clean(c.retencionId))
    .map((c) => c.id);
  const pagosSnap = await whereIn(ref.collection('payments_payable'), 'compraId', sinRetencionIds);
  const pagosPorCompra = new Map<string, any[]>();
  for (const d of pagosSnap) {
    const p = d.data() as any;
    const lista = pagosPorCompra.get(clean(p.compraId)) ?? [];
    lista.push(p);
    pagosPorCompra.set(clean(p.compraId), lista);
  }
  const rol = rolSnap.exists ? rolSnap.data()! : null;
  const result = buildF103({
    periodo,
    retenciones,
    compras: comprasMes.map((c) => ({ ...c, pagos: pagosPorCompra.get(c.id) ?? [] })),
    rol: rol ? { aprobado: rol.status === 'aprobado', lines: Array.isArray(rol.lines) ? rol.lines : [] } : null,
  });
  const ruc = clean(companySnap.data()?.ruc || firmaSnap.data()?.ruc);
  const digito = novenoDigito(ruc);
  const vence = digito === null ? null : fechaVencimiento(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, digito);
  const ids = [accounts.renta?.id, accounts.dependencia?.id].filter(Boolean) as string[];
  const saldo = await creditBalance(companyId, ids, hasta);
  const decl = declSnap.exists ? declSnap.data()! : {};
  return {
    periodo,
    ruc,
    empresa: clean(companySnap.data()?.legalName || companySnap.data()?.companyName),
    vence,
    ...result,
    cuadre: { saldoPorEnterar: saldo, retenidoMes: result.totals.retenido, cuadra: Math.abs(saldo - result.totals.retenido) < 0.01 },
    accounts,
    declaracion: {
      estado: clean(decl.estado) || 'por_declarar',
      numeroFormulario: clean(decl.numeroFormulario) || null,
      fechaDeclaracion: clean(decl.fechaDeclaracion) || null,
      pago: decl.pago ?? null,
      totales: decl.totales ?? null,
    },
  };
}

export async function loadRdep(companyId: string, year: number) {
  const ref = company(companyId);
  const [employees, roles, pagosSnap, config, companySnap, firmaSnap] = await Promise.all([
    listEmployees(companyId),
    loadRoles(companyId),
    ref.collection('nomina_pagos').get(),
    loadPayrollConfig(companyId),
    ref.get(),
    ref.collection('config').doc('perfil_firma').get(),
  ]);
  const pagos: RdepPago[] = pagosSnap.docs.map((d) => d.data() as RdepPago);
  const result = buildRdep(year, employees, roles, pagos, config.parametros[String(year)]);
  const c = companySnap.data() ?? {};
  const ruc = clean(c.ruc);
  // El RDEP no sigue el calendario mensual: el SRI fija sus fechas por resolución (para 2025 fueron
  // del 21 de enero al 7 de febrero según el noveno dígito). No se calcula una fecha que no esté confirmada.
  const estab = clean(firmaSnap.data()?.codigo_establecimiento) || '001';
  // XML del anexo (esquema RDEP 2023): errores que impiden generarlo y avisos para revisar.
  const xml = buildRdepXml({ ruc, year, estab, empleados: result.empleados });
  return {
    ...result,
    empresa: { nombre: clean(c.legalName || c.companyName), ruc },
    novenoDigito: novenoDigito(ruc),
    xml: { esquema: RDEP_SCHEMA, listo: Boolean(xml.xml), errores: xml.errores, avisos: xml.avisos },
    xmlTexto: xml.xml,
  };
}
