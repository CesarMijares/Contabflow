/**
 * Nómina e IESS (ítem 43): datos en Firestore.
 * - companies/{id}/empleados/{empleadoId}: ficha.
 * - companies/{id}/roles_pago/{YYYY-MM}: novedades del borrador; al aprobar, la foto del rol,
 *   el asiento y los pagos. Un rol aprobado no cambia aunque cambie la ficha.
 * - companies/{id}/nomina_pagos/{id}: pagos de décimos acumulados.
 * - companies/{id}/config/nomina: región del décimo cuarto y ajustes de parámetros por año.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { loadMoneyAccounts, sugeridasPorUso } from '@/lib/money-accounts-admin';
import { normalizeText } from '@/lib/sales-accounts';
import { loadCostCenters } from '@/lib/cost-centers-admin';
import { usableCenter } from '@/lib/cost-centers';
import {
  MESES,
  PAYROLL_ACCOUNTS,
  computeLine,
  inPayroll,
  paramsFor,
  periodId,
  round2,
  totalsOf,
  type Employee,
  type Novedades,
  type PayrollAccountKey,
  type PayrollLine,
  type PayrollParams,
  type Region,
  type ResolvedAccount,
  type YearToDate,
  GASTOS_RUBROS,
  type GastosDetalle,
} from '@/lib/payroll';

export type PayrollConfig = { region: Region; parametros: Record<string, Partial<PayrollParams>> };

const company = (companyId: string) => adminDb.collection('companies').doc(companyId);

export async function loadPayrollConfig(companyId: string): Promise<PayrollConfig> {
  const snap = await company(companyId).collection('config').doc('nomina').get();
  const d = snap.data() ?? {};
  return { region: d.region === 'costa' ? 'costa' : 'sierra', parametros: (d.parametros && typeof d.parametros === 'object' ? d.parametros : {}) as PayrollConfig['parametros'] };
}

export async function listEmployees(companyId: string): Promise<Employee[]> {
  const snap = await company(companyId).collection('empleados').get();
  return snap.docs
    .map((d) => {
      const e = d.data();
      return {
        id: d.id,
        nombre: String(e.nombre ?? ''),
        cedula: String(e.cedula ?? ''),
        correo: String(e.correo ?? ''),
        cargo: String(e.cargo ?? ''),
        fechaIngreso: String(e.fechaIngreso ?? ''),
        fechaSalida: e.fechaSalida ? String(e.fechaSalida) : null,
        sueldo: Number(e.sueldo ?? 0),
        centroCostoId: e.centroCostoId ? String(e.centroCostoId) : null,
        decimoTercero: e.decimoTercero === 'mensual' ? 'mensual' : 'acumulado',
        decimoCuarto: e.decimoCuarto === 'mensual' ? 'mensual' : 'acumulado',
        fondosReserva: e.fondosReserva === 'iess' ? 'iess' : 'rol',
        cargas: Number(e.cargas ?? 0),
        gastosProyectados: Number(e.gastosProyectados ?? 0),
        ...(e.apellidos && e.nombres ? { apellidos: String(e.apellidos), nombres: String(e.nombres) } : {}),
        gastosDetalle: e.gastosDetalle
          ? (Object.fromEntries(GASTOS_RUBROS.map(([k]) => [k, Number(e.gastosDetalle[k] ?? 0)])) as GastosDetalle)
          : null,
        activo: e.activo !== false,
      } as Employee;
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export type StoredRol = {
  id: string;
  year: number;
  month: number;
  status: 'borrador' | 'aprobado';
  novedades: Record<string, Novedades>;
  lines?: PayrollLine[];
  journalEntryId?: string | null;
  params?: PayrollParams;
  pagos?: Partial<Record<'netos' | 'iess', { entryId: string; fecha: string; cuentaId: string; monto: number }>>;
  approvedAt?: unknown;
};

export async function loadRoles(companyId: string): Promise<StoredRol[]> {
  const snap = await company(companyId).collection('roles_pago').get();
  return snap.docs.map((d) => {
    const r = d.data();
    const [y, m] = d.id.split('-').map(Number);
    return {
      id: d.id,
      year: Number(r.year ?? y),
      month: Number(r.month ?? m),
      status: r.status === 'aprobado' ? 'aprobado' : 'borrador',
      novedades: r.novedades ?? {},
      lines: Array.isArray(r.lines) ? r.lines : undefined,
      journalEntryId: r.journalEntryId ?? null,
      params: r.params,
      pagos: r.pagos ?? {},
      approvedAt: r.approvedAt ?? null,
    };
  });
}

/** Lo pagado, aportado y retenido en el año antes del mes, según los roles aprobados. */
export function yearToDate(roles: StoredRol[], year: number, month: number): Map<string, YearToDate> {
  const out = new Map<string, YearToDate>();
  for (const r of roles) {
    if (r.status !== 'aprobado' || r.year !== year || r.month >= month || !r.lines) continue;
    for (const l of r.lines) {
      const cur = out.get(l.employeeId) ?? { meses: 0, gravado: 0, aporte: 0, retenido: 0 };
      cur.meses += 1;
      cur.gravado = round2(cur.gravado + Number(l.base ?? 0));
      cur.aporte = round2(cur.aporte + Number(l.aportePersonal ?? 0));
      cur.retenido = round2(cur.retenido + Number(l.retencionIr ?? 0));
      out.set(l.employeeId, cur);
    }
  }
  return out;
}

/** Rol del mes: el aprobado tal como quedó, o el borrador calculado con las fichas de hoy. */
export async function buildRol(companyId: string, year: number, month: number) {
  const [config, employees, roles, centers] = await Promise.all([loadPayrollConfig(companyId), listEmployees(companyId), loadRoles(companyId), loadCostCenters(companyId)]);
  const id = periodId(year, month);
  const stored = roles.find((r) => r.id === id);
  if (stored?.status === 'aprobado' && stored.lines) {
    return { id, year, month, config, employees, roles, stored, approved: true, params: stored.params ?? paramsFor(year, config.parametros[String(year)]), lines: stored.lines, totals: totalsOf(stored.lines) };
  }
  const params = paramsFor(year, config.parametros[String(year)]);
  const ytd = yearToDate(roles, year, month);
  const novedades = stored?.novedades ?? {};
  const lines = employees
    .filter((e) => inPayroll(e, year, month))
    .map((e) => {
      const line = computeLine(e, year, month, novedades[e.id], params, ytd.get(e.id));
      return { ...line, centroCostoId: usableCenter(centers.centers, e.centroCostoId) };
    });
  return { id, year, month, config, employees, roles, stored: stored ?? null, approved: false, params, lines, totals: totalsOf(lines) };
}

/** Saldo pendiente de décimos acumulados por empleado (provisionado en roles aprobados − pagado). */
export async function pendingBenefits(companyId: string, roles?: StoredRol[]) {
  const all = roles ?? (await loadRoles(companyId));
  const pagos = await company(companyId).collection('nomina_pagos').get();
  const out = new Map<string, { nombre: string; decimoTercero: number; decimoCuarto: number }>();
  const add = (id: string, nombre: string, k: 'decimoTercero' | 'decimoCuarto', v: number) => {
    const cur = out.get(id) ?? { nombre, decimoTercero: 0, decimoCuarto: 0 };
    cur[k] = round2(cur[k] + v);
    if (nombre) cur.nombre = nombre;
    out.set(id, cur);
  };
  for (const r of all) {
    if (r.status !== 'aprobado' || !r.lines) continue;
    for (const l of r.lines) {
      add(l.employeeId, l.nombre, 'decimoTercero', Number(l.decimoTercero ?? 0) - Number(l.decimoTerceroPagado ?? 0));
      add(l.employeeId, l.nombre, 'decimoCuarto', Number(l.decimoCuarto ?? 0) - Number(l.decimoCuartoPagado ?? 0));
    }
  }
  for (const d of pagos.docs) {
    const p = d.data();
    if (p.status === 'anulado') continue;
    const k = p.concepto === 'decimoCuarto' ? 'decimoCuarto' : 'decimoTercero';
    for (const e of Array.isArray(p.empleados) ? p.empleados : []) add(String(e.id), String(e.nombre ?? ''), k, -Number(e.monto ?? 0));
  }
  return out;
}

const free = (taken: Set<string>, code: string) => {
  let n = Number(code);
  while (taken.has(String(n))) n += 1;
  return String(n);
};

/**
 * Cuentas de nómina: usa las que ya tenga la empresa (por clave de sistema o nombre equivalente
 * del mismo tipo) y crea las que falten con un código libre.
 */
export async function ensurePayrollAccounts(companyId: string, uid: string, keys?: PayrollAccountKey[]): Promise<Record<PayrollAccountKey, ResolvedAccount>> {
  const ref = company(companyId).collection('chart_of_accounts');
  const snap = await ref.get();
  const accounts = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  const codes = new Set(accounts.map((a) => String(a.code ?? '')));
  const out = {} as Record<PayrollAccountKey, ResolvedAccount>;
  for (const def of PAYROLL_ACCOUNTS) {
    if (keys && !keys.includes(def.key)) continue;
    const found =
      accounts.find((a) => a.systemKey === def.id && a.isActive !== false) ??
      accounts.find(
        (a) => a.isActive !== false && a.acceptsEntries !== false && (!a.type || a.type === def.type) && def.aliases.includes(normalizeText(String(a.name ?? '')).trim())
      );
    if (found) {
      out[def.key] = { id: found.id, code: String(found.code ?? ''), name: String(found.name ?? '') };
      continue;
    }
    const code = free(codes, def.code);
    codes.add(code);
    await ref.doc(def.id).set(
      {
        code,
        name: def.name,
        type: def.type,
        nature: def.type === 'LIABILITY' ? 'CREDIT' : 'DEBIT',
        financialGroup: def.type === 'EXPENSE' ? 'EXPENSE' : def.type === 'ASSET' ? 'CURRENT_ASSET' : 'CURRENT_LIABILITY',
        parentId: null,
        balance: 0,
        isActive: true,
        acceptsEntries: true,
        systemKey: def.id,
        companyId,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: uid || 'sistema',
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    out[def.key] = { id: def.id, code, name: def.name };
  }
  return out;
}

/** Cuentas de caja y bancos para pagar (O-26: las registradas y las del plan de cuentas). */
export async function paymentAccounts(companyId: string) {
  return (await paymentAccountsWithDefaults(companyId)).cuentasPago;
}

/** Las mismas cuentas y la sugerida para cada uso. */
export async function paymentAccountsWithDefaults(companyId: string) {
  const { opciones, usos } = await loadMoneyAccounts(companyId);
  return {
    cuentasPago: opciones.filter((o) => o.tipo !== 'tarjeta').map((o) => ({ id: o.id, code: o.code, name: o.registrada ? o.etiqueta : o.name })),
    sugeridas: sugeridasPorUso(opciones, usos),
  };
}

export const periodLabel = (year: number, month: number) => `${MESES[month - 1]} ${year}`;
