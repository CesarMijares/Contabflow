/**
 * Formulario 103 (mensual) y anexo RDEP / Formulario 107 (anual). Ítem 44, prototipo p44.
 * Cálculo puro, sin Firestore.
 *
 * 103: comprobantes de retención AUTORIZADOS del mes agrupados por código de renta, la retención en
 * relación de dependencia (302) del rol de nómina aprobado y las compras del mes sin retención (332).
 * Casilleros: para códigos numéricos de tres dígitos, base = código y retenido = código + 50
 * (confirmado en declaraciones publicadas: 302/352, 303/353, 312/362, 322/372). 303A = 3030/3530.
 * Para los demás códigos con letra no se inventa el casillero: se ubican por concepto.
 */
import { NATURAL_PERSON_TABLES, naturalPersonTax } from '@/lib/tax-reconciliation';
import { RETENCIONES_RENTA } from '@/lib/withholding';
import { CANASTAS_POR_CARGAS, paramsFor, workedDays, type Employee, type PayrollLine } from '@/lib/payroll';

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const clean = (v: unknown) => String(v ?? '').trim();

export function casilleros(codigo: string): { base: string | null; retenido: string | null } {
  if (codigo === '332') return { base: '332', retenido: null };
  if (codigo === '303A') return { base: '3030', retenido: '3530' };
  if (/^3\d\d$/.test(codigo)) return { base: codigo, retenido: String(Number(codigo) + 50) };
  return { base: null, retenido: null };
}

const CONCEPTOS: Record<string, string> = Object.fromEntries(RETENCIONES_RENTA.map((r) => [r.codigo, r.concepto]));
CONCEPTOS['302'] = 'En relación de dependencia';
CONCEPTOS['332'] = 'Pagos de bienes o servicios no sujetos a retención';

export type F103Row = {
  codigo: string;
  concepto: string;
  casilleroBase: string | null;
  casilleroRetenido: string | null;
  base: number;
  retenido: number;
  origen: string;
  documentos: number;
};

export type F103Input = {
  retenciones: Array<{ id: string; numero?: string; fechaEmision: string; estadoSRI?: string; lineas?: any[] }>;
  compras: Array<{ id: string; fecha: string; estado?: string; subtotal?: number; retencionId?: string | null; numeroDocumento?: string }>;
  rol: { aprobado: boolean; lines?: PayrollLine[] } | null;
  periodo: string; // YYYY-MM
};

export function buildF103({ retenciones, compras, rol, periodo }: F103Input) {
  const enMes = (fecha: string) => clean(fecha).slice(0, 7) === periodo;
  const rows = new Map<string, F103Row>();
  const add = (codigo: string, base: number, retenido: number, origen: string) => {
    const cas = casilleros(codigo);
    const cur =
      rows.get(codigo) ??
      ({ codigo, concepto: CONCEPTOS[codigo] ?? `Código ${codigo}`, casilleroBase: cas.base, casilleroRetenido: cas.retenido, base: 0, retenido: 0, origen, documentos: 0 } as F103Row);
    cur.base = round2(cur.base + base);
    cur.retenido = round2(cur.retenido + retenido);
    cur.documentos += 1;
    rows.set(codigo, cur);
  };

  const avisos: string[] = [];
  const pendientes = retenciones.filter((r) => enMes(r.fechaEmision) && clean(r.estadoSRI).toUpperCase() !== 'AUTORIZADO');
  if (pendientes.length) {
    avisos.push(
      `${pendientes.length} comprobante(s) de retención del mes sin autorizar no se incluyen (${pendientes
        .slice(0, 5)
        .map((r) => r.numero || r.id)
        .join(', ')}${pendientes.length > 5 ? '…' : ''}). Autorízalos o anúlalos.`
    );
  }
  let retencionesCompras = 0;
  for (const r of retenciones) {
    if (!enMes(r.fechaEmision) || clean(r.estadoSRI).toUpperCase() !== 'AUTORIZADO') continue;
    const porCodigo = new Map<string, { base: number; ret: number }>();
    for (const l of Array.isArray(r.lineas) ? r.lineas : []) {
      if (clean(l.impuesto) !== '1') continue;
      const c = clean(l.codigo);
      const cur = porCodigo.get(c) ?? { base: 0, ret: 0 };
      cur.base += num(l.baseImponible);
      cur.ret += num(l.valorRetenido);
      porCodigo.set(c, cur);
    }
    for (const [c, v] of porCodigo) {
      add(c, round2(v.base), round2(v.ret), 'Comprobantes de retención autorizados');
      retencionesCompras = round2(retencionesCompras + v.ret);
    }
  }

  const sinRetencion = compras.filter((c) => enMes(c.fecha) && !clean(c.estado).toLowerCase().includes('anulad') && !clean(c.retencionId));
  for (const c of sinRetencion) add('332', round2(num(c.subtotal)), 0, 'Compras sin comprobante de retención');
  if (sinRetencion.length) {
    avisos.push(`${sinRetencion.length} compra(s) del mes sin retención se declaran como no sujetas (332). Revisa que de verdad no correspondía retener.`);
  }

  let dependencia = 0;
  if (rol?.aprobado && rol.lines?.length) {
    const base = round2(rol.lines.reduce((s, l) => s + num(l.base), 0));
    dependencia = round2(rol.lines.reduce((s, l) => s + num(l.retencionIr), 0));
    rows.set('302', {
      codigo: '302',
      concepto: CONCEPTOS['302'],
      casilleroBase: '302',
      casilleroRetenido: '352',
      base,
      retenido: dependencia,
      origen: 'Rol de nómina aprobado',
      documentos: rol.lines.length,
    });
  } else if (rol && !rol.aprobado) {
    avisos.push('El rol de nómina del mes no está aprobado: la relación de dependencia (302) no se incluye.');
  }

  const orden = (c: string) => (c === '302' ? '0' : c === '332' ? 'z' : c);
  const list = [...rows.values()].sort((a, b) => orden(a.codigo).localeCompare(orden(b.codigo)));
  return {
    rows: list,
    totals: {
      base: round2(list.reduce((s, r) => s + r.base, 0)),
      retenido: round2(list.reduce((s, r) => s + r.retenido, 0)),
      retencionesCompras,
      dependencia,
    },
    avisos,
  };
}

/* ---------- RDEP / 107 ---------- */

export type RdepEmployee = {
  employeeId: string;
  nombre: string;
  cedula: string;
  meses: number;
  mesesEsperados: number;
  mesesFaltantes: string[];
  sueldos: number;
  sobresueldos: number;
  decimoTercero: number;
  decimoCuarto: number;
  fondosReserva: number;
  aportePersonal: number;
  baseImponible: number;
  impuestoCausado: number;
  rebaja: number;
  impuestoNeto: number;
  retenido: number;
  diferencia: number;
  cuadra: boolean;
  cargas: number;
  gastosProyectados: number;
  apellidos?: string;
  nombres?: string;
  gastosDetalle?: import('@/lib/payroll').GastosDetalle | null;
};

export type RdepRol = { id: string; year: number; month: number; status: string; lines?: PayrollLine[] };
export type RdepPago = { concepto: string; fecha: string; status?: string; empleados?: Array<{ id: string; monto: number }> };

export function buildRdep(year: number, employees: Employee[], roles: RdepRol[], pagos: RdepPago[], overrides?: Record<string, unknown> | null) {
  const params = paramsFor(year, overrides as any);
  const years = Object.keys(NATURAL_PERSON_TABLES).map(Number).sort((a, b) => a - b);
  const tablaAnio = years.includes(year) ? year : [...years].reverse().find((y) => y <= year) ?? years[0];
  const table = NATURAL_PERSON_TABLES[tablaAnio];
  const aprobados = roles.filter((r) => r.year === year && r.status === 'aprobado' && r.lines);
  const byEmp = new Map<string, RdepEmployee>();
  const empById = new Map(employees.map((e) => [e.id, e]));
  const get = (id: string, nombre = '', cedula = '') => {
    let cur = byEmp.get(id);
    if (!cur) {
      const e = empById.get(id);
      cur = {
        employeeId: id,
        nombre: e?.nombre ?? nombre,
        cedula: e?.cedula ?? cedula,
        meses: 0,
        mesesEsperados: 0,
        mesesFaltantes: [],
        sueldos: 0,
        sobresueldos: 0,
        decimoTercero: 0,
        decimoCuarto: 0,
        fondosReserva: 0,
        aportePersonal: 0,
        baseImponible: 0,
        impuestoCausado: 0,
        rebaja: 0,
        impuestoNeto: 0,
        retenido: 0,
        diferencia: 0,
        cuadra: true,
        cargas: e?.cargas ?? 0,
        gastosProyectados: e?.gastosProyectados ?? 0,
        apellidos: e?.apellidos,
        nombres: e?.nombres,
        gastosDetalle: e?.gastosDetalle ?? null,
      };
      byEmp.set(id, cur);
    }
    return cur;
  };
  const mesesConRol = new Map<string, Set<number>>();
  for (const r of aprobados) {
    for (const l of r.lines!) {
      const e = get(l.employeeId, l.nombre, l.cedula);
      e.meses += 1;
      e.sueldos = round2(e.sueldos + num(l.sueldoMes));
      e.sobresueldos = round2(e.sobresueldos + num(l.horasExtra) + num(l.otrosIngresos));
      e.decimoTercero = round2(e.decimoTercero + num(l.decimoTerceroPagado));
      e.decimoCuarto = round2(e.decimoCuarto + num(l.decimoCuartoPagado));
      e.fondosReserva = round2(e.fondosReserva + num(l.fondosReservaPagado) + num(l.fondosReservaIess));
      e.aportePersonal = round2(e.aportePersonal + num(l.aportePersonal));
      e.retenido = round2(e.retenido + num(l.retencionIr));
      if (!mesesConRol.has(l.employeeId)) mesesConRol.set(l.employeeId, new Set());
      mesesConRol.get(l.employeeId)!.add(r.month);
    }
  }
  // Décimos acumulados: se reportan cuando se pagan (fecha del pago dentro del año).
  for (const p of pagos) {
    if (p.status === 'anulado' || clean(p.fecha).slice(0, 4) !== String(year)) continue;
    const k = p.concepto === 'decimoCuarto' ? 'decimoCuarto' : p.concepto === 'decimoTercero' ? 'decimoTercero' : null;
    if (!k) continue;
    for (const x of p.empleados ?? []) {
      const e = get(String(x.id));
      e[k] = round2(e[k] + num(x.monto));
    }
  }
  const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  for (const emp of employees) {
    const esperados = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => workedDays(emp, year, m) > 0);
    if (!esperados.length && !byEmp.has(emp.id)) continue;
    const e = get(emp.id);
    e.mesesEsperados = esperados.length;
    const con = mesesConRol.get(emp.id) ?? new Set<number>();
    e.mesesFaltantes = esperados.filter((m) => !con.has(m)).map((m) => MESES_CORTOS[m - 1]);
  }
  for (const e of byEmp.values()) {
    e.baseImponible = round2(Math.max(0, e.sueldos + e.sobresueldos - e.aportePersonal));
    e.impuestoCausado = naturalPersonTax(e.baseImponible, table).tax;
    const cargas = Math.max(0, Math.min(5, Math.round(num(e.cargas))));
    e.rebaja = e.impuestoCausado > 0 ? round2(Math.min(0.18 * Math.min(num(e.gastosProyectados), CANASTAS_POR_CARGAS[cargas] * params.canasta), e.impuestoCausado)) : 0;
    e.impuestoNeto = round2(Math.max(0, e.impuestoCausado - e.rebaja));
    e.diferencia = round2(e.impuestoNeto - e.retenido);
    e.cuadra = Math.abs(e.diferencia) < 0.01;
  }
  const list = [...byEmp.values()].filter((e) => e.meses > 0 || e.mesesEsperados > 0).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const sum = (k: keyof RdepEmployee) => round2(list.reduce((s, e) => s + num(e[k]), 0));
  return {
    year,
    tablaAnio,
    empleados: list,
    totals: {
      sueldos: sum('sueldos'),
      sobresueldos: sum('sobresueldos'),
      decimoTercero: sum('decimoTercero'),
      decimoCuarto: sum('decimoCuarto'),
      fondosReserva: sum('fondosReserva'),
      aportePersonal: sum('aportePersonal'),
      baseImponible: sum('baseImponible'),
      impuestoCausado: sum('impuestoCausado'),
      rebaja: sum('rebaja'),
      retenido: sum('retenido'),
    },
    mesesAprobados: new Set(aprobados.map((r) => r.month)).size,
  };
}
