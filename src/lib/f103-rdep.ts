/**
 * Formulario 103 (mensual) y anexo RDEP / Formulario 107 (anual). Ítem 44, prototipo p44.
 * Cálculo puro, sin Firestore.
 *
 * 103: comprobantes de retención AUTORIZADOS agrupados por código de renta, la retención en
 * relación de dependencia (302) del rol de nómina aprobado y las compras sin retención con causal
 * verificada de no sujeción (332). El período es el del pago o crédito en cuenta (art. 50 LRTI),
 * no el de emisión del comprobante: se usa `fechaPagoCredito` (la fecha de la compra vinculada:
 * pago al contado o crédito en cuentas por pagar al registrarla) y solo si no consta se cae a
 * `fechaEmision`, avisándolo. Limitación: el modelo no guarda una fecha de pago/crédito propia
 * de la retención, así que la fecha de la compra es el campo existente más cercano.
 * Casilleros según la guía oficial SRI del Formulario 103: para códigos numéricos de tres dígitos,
 * base = código y retenido = código + 50 (302/352, 303/353, 312/362, 322/372), y los especiales
 * 303A = 3030/3530, 312A = 3120/3620, 312C = 3121/3621, 343A = 343/393, 343B = 3430/3450 y el
 * residual 3 % (código 3440 en el catálogo) = 3440/3940. Para cualquier otro código no se inventa
 * el casillero: se ubica por concepto.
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

/** Casilleros especiales de la guía oficial del Formulario 103 (rompen la regla código + 50). */
const CASILLEROS_ESPECIALES: Record<string, { base: string; retenido: string | null }> = {
  '303A': { base: '3030', retenido: '3530' },
  '312A': { base: '3120', retenido: '3620' },
  '312C': { base: '3121', retenido: '3621' },
  '343A': { base: '343', retenido: '393' },
  '343B': { base: '3430', retenido: '3450' },
  // Residual 3 %: la guía lo ubica en 3440/3940; si su código oficial es 340 o 3440 sigue
  // pendiente de confirmar, así que el catálogo conserva 3440 y aquí solo se mapea el casillero.
  '3440': { base: '3440', retenido: '3940' },
  '332': { base: '332', retenido: null },
};

export function casilleros(codigo: string): { base: string | null; retenido: string | null } {
  const especial = CASILLEROS_ESPECIALES[codigo];
  if (especial) return especial;
  if (/^3\d\d$/.test(codigo)) return { base: codigo, retenido: String(Number(codigo) + 50) };
  return { base: null, retenido: null };
}

export type PagoCompra = {
  method?: string;
  amount?: number;
  status?: string;
  paymentBreakdown?: Array<{ method?: string; amount?: number }>;
};

/**
 * Causal verificable de no sujeción (332) con los datos que el modelo ya guarda. Hoy solo la
 * tarjeta de crédito/débito: forma de pago de la compra o pagos a proveedor íntegramente con
 * tarjeta que cubren el total. El proveedor no guarda régimen (RIMPE Negocios Populares) y no
 * consta un umbral de monto mínimo en el código ni en la guía leída, así que esas causales no
 * se pueden verificar y no se asumen. Devuelve la causal o null.
 */
export function causalNoSujeta332(compra: { formaPago?: string | null; total?: number; pagos?: PagoCompra[] }): string | null {
  if (clean(compra.formaPago).toLowerCase().includes('tarjeta')) return 'pago con tarjeta de crédito/débito';
  const lineas = (compra.pagos ?? [])
    .filter((p) => clean(p.status).toLowerCase() !== 'reversed')
    .flatMap((p) =>
      Array.isArray(p.paymentBreakdown) && p.paymentBreakdown.length
        ? p.paymentBreakdown.map((b) => ({ method: clean(b.method), amount: num(b.amount) }))
        : [{ method: clean(p.method), amount: num(p.amount) }]
    )
    .filter((l) => l.amount > 0);
  const total = num(compra.total);
  if (
    lineas.length &&
    total > 0 &&
    lineas.every((l) => l.method === 'tarjeta_credito' || l.method === 'tarjeta_debito') &&
    lineas.reduce((s, l) => s + l.amount, 0) >= total - 0.01
  ) {
    return 'pago con tarjeta de crédito/débito';
  }
  return null;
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
  retenciones: Array<{
    id: string;
    numero?: string;
    fechaEmision: string;
    /** Pago o crédito en cuenta (art. 50 LRTI): fecha de la compra vinculada, si consta. */
    fechaPagoCredito?: string | null;
    estadoSRI?: string;
    lineas?: any[];
  }>;
  compras: Array<{
    id: string;
    fecha: string;
    estado?: string;
    subtotal?: number;
    total?: number;
    formaPago?: string | null;
    pagos?: PagoCompra[];
    retencionId?: string | null;
    numeroDocumento?: string;
  }>;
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
  // Período por pago/crédito en cuenta (art. 50 LRTI); sin ese dato se cae a la emisión.
  const fechaPeriodo = (r: F103Input['retenciones'][number]) => clean(r.fechaPagoCredito) || clean(r.fechaEmision);
  const pendientes = retenciones.filter((r) => enMes(fechaPeriodo(r)) && clean(r.estadoSRI).toUpperCase() !== 'AUTORIZADO');
  if (pendientes.length) {
    avisos.push(
      `${pendientes.length} comprobante(s) de retención del mes sin autorizar no se incluyen (${pendientes
        .slice(0, 5)
        .map((r) => r.numero || r.id)
        .join(', ')}${pendientes.length > 5 ? '…' : ''}). Autorízalos o anúlalos.`
    );
  }
  const sinFechaPago = retenciones.filter(
    (r) => enMes(fechaPeriodo(r)) && clean(r.estadoSRI).toUpperCase() === 'AUTORIZADO' && !clean(r.fechaPagoCredito)
  );
  if (sinFechaPago.length) {
    avisos.push(
      `${sinFechaPago.length} comprobante(s) sin compra vinculada se agruparon por fecha de emisión: no consta su fecha de pago o crédito en cuenta (art. 50 LRTI).`
    );
  }
  let retencionesCompras = 0;
  for (const r of retenciones) {
    if (!enMes(fechaPeriodo(r)) || clean(r.estadoSRI).toUpperCase() !== 'AUTORIZADO') continue;
    const porCodigo = new Map<string, { base: number; ret: number }>();
    for (const l of Array.isArray(r.lineas) ? r.lineas : []) {
      if (clean(l.impuesto) !== '1') continue;
      const c = clean(l.codigo);
      const cur = porCodigo.get(c) ?? { base: 0, ret: 0 };
      // 322: la base del casillero es el 10 % de la prima. Las líneas nuevas guardan la prima
      // en primaSeguro (y la base ya reducida); en las anteriores baseImponible era la prima.
      cur.base += c === '322' ? round2(num(l.primaSeguro ?? l.baseImponible) * 0.1) : num(l.baseImponible);
      cur.ret += num(l.valorRetenido);
      porCodigo.set(c, cur);
    }
    for (const [c, v] of porCodigo) {
      add(c, round2(v.base), round2(v.ret), 'Comprobantes de retención autorizados');
      retencionesCompras = round2(retencionesCompras + v.ret);
    }
  }

  // 332 solo con causal verificable; el resto no entra y queda en aviso para revisión.
  const sinRetencion = compras.filter((c) => enMes(c.fecha) && !clean(c.estado).toLowerCase().includes('anulad') && !clean(c.retencionId));
  const conCausal = sinRetencion.filter((c) => causalNoSujeta332(c));
  const sinCausal = sinRetencion.filter((c) => !causalNoSujeta332(c));
  for (const c of conCausal) add('332', round2(num(c.subtotal)), 0, `Compras no sujetas a retención (${causalNoSujeta332(c)})`);
  if (conCausal.length) {
    avisos.push(`${conCausal.length} compra(s) sin retención se declaran como no sujetas (332) con causal verificada: pago con tarjeta de crédito/débito.`);
  }
  if (sinCausal.length) {
    avisos.push(
      `${sinCausal.length} compra(s) del mes sin retención y sin causal verificada, no incluido en 332 (${sinCausal
        .slice(0, 5)
        .map((c) => c.numeroDocumento || c.id)
        .join(', ')}${sinCausal.length > 5 ? '…' : ''}). Revisa si correspondía retener o si aplica una causal de no sujeción que ContabFlow aún no registra.`
    );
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
