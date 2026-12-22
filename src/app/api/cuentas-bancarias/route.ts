import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { accessDeniedResponse, HttpError, safeErrorMessage } from '@/lib/http-error';
import { bookBalances, cuentasRef, loadMoneyAccounts, sugeridasPorUso, usosRef } from '@/lib/money-accounts-admin';
import {
  etiquetaCuenta,
  opcionesDinero,
  sanitizarCuenta,
  siguienteCodigo,
  TIPOS_CUENTA,
  USOS,
  usoPermite,
  vinculable,
  type CuentaDinero,
  type MapaUsos,
  type TipoCuenta,
  type UsoId,
} from '@/lib/money-accounts';
import { accountType, usableAccounts, type AccountData } from '@/lib/sales-accounts-core';
import { requireActiveSession } from '@/lib/session-guard';

/**
 * Bancos, cajas y tarjetas de la empresa (O-26). Registrar una cuenta nunca crea un asiento: el saldo
 * del estado de cuenta solo se compara con los libros. No se borran: se desactivan con saldo cero.
 */

const clean = (v: unknown) => String(v ?? '').trim();

async function authorize(request: NextRequest, companyId: string, action: string) {
  if (!companyId) throw new HttpError('Empresa obligatoria.', 400);
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(header.slice(7));
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action}.`);
  await requireCompanyPlan(companyId, 'basic', 'Cuentas bancarias', action);
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams;
    const companyId = clean(q.get('companyId'));
    await authorize(request, companyId, 'ver las cuentas bancarias');

    // Saldo de una cuenta a una fecha, para compararlo con el estado de cuenta.
    const accountId = clean(q.get('accountId'));
    const fecha = clean(q.get('fecha'));
    if (accountId) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new HttpError('Fecha inválida.', 400);
      return NextResponse.json({ saldo: (await bookBalances(companyId, [accountId], fecha)).get(accountId) ?? 0 });
    }

    const { plan, registradas, usos, opciones } = await loadMoneyAccounts(companyId);
    const porId = new Map(plan.map((a) => [a.id, a]));
    const filas = [
      ...registradas,
      // Las que ya están en el plan de cuentas y falta completar.
      ...opciones.filter((o) => !o.registrada).map((o) => ({ id: '', tipo: o.tipo, nombre: o.name, accountId: o.id, activa: true }) as CuentaDinero),
    ];
    const saldos = await bookBalances(companyId, filas.map((f) => f.accountId));
    const usados = new Set(filas.map((f) => f.accountId));
    return NextResponse.json({
      cuentas: filas
        .map((f) => ({
          id: f.id,
          tipo: f.tipo,
          nombre: f.nombre,
          clase: f.clase ?? null,
          numero: f.numero ?? '',
          etiqueta: f.id ? etiquetaCuenta(f) : f.nombre,
          accountId: f.accountId,
          code: clean(porId.get(f.accountId)?.code),
          accountName: clean(porId.get(f.accountId)?.name),
          activa: f.activa,
          otrosUsos: f.otrosUsos ?? [],
          saldoFecha: f.saldoFecha ?? null,
          saldoEstado: f.saldoEstado ?? null,
          saldo: (saldos.get(f.accountId) ?? 0) * (f.tipo === 'tarjeta' ? -1 : 1) || 0,
        }))
        .sort((a, b) => Number(b.activa) - Number(a.activa) || a.code.localeCompare(b.code, 'es', { numeric: true })),
      usos,
      sugeridas: sugeridasPorUso(opciones, usos),
      vinculables: usableAccounts(plan)
        .filter((a) => !usados.has(a.id))
        .flatMap((a) =>
          (['banco', 'tarjeta'] as TipoCuenta[]).filter((t) => vinculable(a, t)).map((t) => ({ id: a.id, code: clean(a.code), name: clean(a.name), pasivo: t === 'tarjeta' }))
        ),
    });
  } catch (error: any) {
    return failure(error, 'No se pudieron cargar las cuentas bancarias.');
  }
}

/** Deja cada uso en una sola cuenta y quita los que esta cuenta ya no tiene. */
function nuevosUsos(actuales: MapaUsos, accountId: string, pedidos: UsoId[]): MapaUsos {
  const out: MapaUsos = {};
  for (const [uso, id] of Object.entries(actuales) as [UsoId, string][]) if (id !== accountId) out[uso] = id;
  for (const uso of pedidos) out[uso] = accountId;
  return out;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const uid = await authorize(request, companyId, 'registrar cuentas bancarias');
    const parsed = sanitizarCuenta(body);
    if ('error' in parsed) throw new HttpError(parsed.error, 400);
    const { cuenta, usos } = parsed;
    const enlazada = clean(body.accountId);

    const planRef = adminDb.collection('companies').doc(companyId).collection('chart_of_accounts');
    const nuevaRef = cuentasRef(companyId).doc();
    const nuevaCuentaRef = planRef.doc();
    const result = await adminDb.runTransaction(async (tx) => {
      const [planSnap, regSnap, usosSnap] = await Promise.all([tx.get(planRef), tx.get(cuentasRef(companyId)), tx.get(usosRef(companyId))]);
      const plan = planSnap.docs.map((d) => ({ ...(d.data() as Omit<AccountData, 'id'>), id: d.id }) as AccountData);
      const registradas = regSnap.docs.map((d) => ({ ...(d.data() as Omit<CuentaDinero, 'id'>), id: d.id }) as CuentaDinero);
      if (cuenta.numero && registradas.some((r) => r.tipo === cuenta.tipo && r.numero === cuenta.numero && r.nombre.toLowerCase() === cuenta.nombre.toLowerCase())) {
        throw new HttpError('Esa cuenta ya está registrada.', 409);
      }

      let accountId = enlazada;
      let code = '';
      if (enlazada) {
        const a = usableAccounts(plan).find((x) => x.id === enlazada);
        if (!a || !vinculable(a, cuenta.tipo)) throw new HttpError(`Esa cuenta contable no sirve para ${TIPOS_CUENTA[cuenta.tipo].toLowerCase()}.`, 400);
        if (registradas.some((r) => r.accountId === enlazada)) throw new HttpError('Esa cuenta contable ya la usa otra cuenta registrada.', 409);
        code = clean(a.code);
      } else {
        const opciones = opcionesDinero(plan, registradas);
        const tarjeta = cuenta.tipo === 'tarjeta';
        const hermana = tarjeta
          ? (usableAccounts(plan).find((a) => a.id === opciones.find((o) => o.tipo === 'tarjeta')?.id) ?? usableAccounts(plan).find((a) => accountType(a) === 'LIABILITY'))
          : usableAccounts(plan).find((a) => a.id === (opciones.find((o) => o.tipo === cuenta.tipo) ?? opciones.find((o) => o.tipo !== 'tarjeta'))?.id);
        code = siguienteCodigo(clean(hermana?.code) || (tarjeta ? '2.1.09.00' : '1.1.01.00'), plan.map((a) => clean(a.code)));
        accountId = nuevaCuentaRef.id;
        tx.set(nuevaCuentaRef, {
          code,
          name: etiquetaCuenta(cuenta),
          type: tarjeta ? 'LIABILITY' : 'ASSET',
          nature: tarjeta ? 'CREDIT' : 'DEBIT',
          financialGroup: tarjeta ? 'CURRENT_LIABILITY' : 'CURRENT_ASSET',
          parentId: (hermana as { parentId?: string | null } | undefined)?.parentId ?? null,
          balance: 0,
          isActive: true,
          acceptsEntries: true,
          companyId,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: uid,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      tx.set(nuevaRef, { ...cuenta, accountId, activa: true, companyId, createdAt: FieldValue.serverTimestamp(), createdBy: uid, updatedAt: FieldValue.serverTimestamp() });
      tx.set(usosRef(companyId), { usos: nuevosUsos((usosSnap.data()?.usos ?? {}) as MapaUsos, accountId, usos), updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
      return { id: nuevaRef.id, accountId, code };
    });
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'tesoreria', description: `Registró la cuenta ${etiquetaCuenta(cuenta)} (${result.code}).` });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    return failure(error, 'No se pudo registrar la cuenta.');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const uid = await authorize(request, companyId, 'editar las cuentas bancarias');

    // Tabla «Cuenta para cada uso»: un uso a la vez, también para cuentas aún sin registrar.
    if (body.uso !== undefined) {
      const uso = USOS.find((u) => u.id === clean(body.uso))?.id;
      const accountId = clean(body.accountId);
      const { opciones } = await loadMoneyAccounts(companyId);
      const opcion = opciones.find((o) => o.id === accountId);
      if (!uso || (accountId && (!opcion || !usoPermite(uso, opcion.tipo)))) throw new HttpError('Esa cuenta no sirve para ese uso.', 400);
      await adminDb.runTransaction(async (tx) => {
        const usos = { ...(((await tx.get(usosRef(companyId))).data()?.usos ?? {}) as MapaUsos) };
        if (accountId) usos[uso] = accountId;
        else delete usos[uso];
        tx.set(usosRef(companyId), { usos, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
      });
      await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'tesoreria', description: `Asignó «${USOS.find((u) => u.id === uso)!.nombre}» a ${opcion?.etiqueta ?? 'ninguna cuenta'}.` });
      return NextResponse.json({ success: true });
    }

    const id = clean(body.id);
    const ref = cuentasRef(companyId).doc(id || '_');
    const actual = (await ref.get()).data() as CuentaDinero | undefined;
    if (!id || !actual) throw new HttpError('Cuenta no encontrada.', 404);

    if (typeof body.activa === 'boolean') {
      if (!body.activa) {
        const saldo = (await bookBalances(companyId, [actual.accountId])).get(actual.accountId) ?? 0;
        if (Math.abs(saldo) >= 0.005) throw new HttpError('La cuenta tiene saldo en libros. Trasládalo a otra cuenta antes de desactivarla.', 409);
      }
      await adminDb.runTransaction(async (tx) => {
        const usos = ((await tx.get(usosRef(companyId))).data()?.usos ?? {}) as MapaUsos;
        tx.update(ref, { activa: body.activa, updatedAt: FieldValue.serverTimestamp() });
        if (!body.activa) tx.set(usosRef(companyId), { usos: nuevosUsos(usos, actual.accountId, []), updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
      });
      await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'tesoreria', description: `${body.activa ? 'Activó' : 'Desactivó'} la cuenta ${etiquetaCuenta(actual)}.` });
      return NextResponse.json({ success: true });
    }

    // El tipo y la cuenta contable no cambian: ya tienen movimientos.
    const parsed = sanitizarCuenta({ ...body, tipo: actual.tipo });
    if ('error' in parsed) throw new HttpError(parsed.error, 400);
    await adminDb.runTransaction(async (tx) => {
      const usos = ((await tx.get(usosRef(companyId))).data()?.usos ?? {}) as MapaUsos;
      tx.update(ref, { ...parsed.cuenta, updatedAt: FieldValue.serverTimestamp() });
      tx.set(usosRef(companyId), { usos: nuevosUsos(usos, actual.accountId, parsed.usos), updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
    });
    await createAuditRecordAdmin({ companyId, uid, action: 'update', module: 'tesoreria', description: `Actualizó la cuenta ${etiquetaCuenta(parsed.cuenta)}.` });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return failure(error, 'No se pudo actualizar la cuenta.');
  }
}
