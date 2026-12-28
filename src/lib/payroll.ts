/**
 * Nómina e IESS (ítem 43, prototipo p43 aprobado). Cálculo puro, sin Firestore.
 *
 * Reglas (Ecuador, sector privado, relación de dependencia):
 * - Materia gravada IESS = sueldo proporcional a los días + horas extra + otros ingresos gravados.
 *   Hora = sueldo ÷ 240; suplementarias +50 %, extraordinarias +100 %.
 * - Aporte personal 9,45 %; patronal 11,15 % + IECE 0,5 % + SECAP 0,5 % (12,15 %).
 * - Décimo tercero = ingresos gravados ÷ 12; décimo cuarto = SBU ÷ 12 (proporcional a los días);
 *   vacaciones = ingresos gravados ÷ 24. Mensualizados o acumulados, según la ficha.
 * - Fondos de reserva 8,33 % desde el mes 13 de trabajo; en el rol o depositados al IESS.
 * - Décimos y fondos de reserva no aportan al IESS (art. 112 del Código del Trabajo) ni pagan IR.
 *   La ley urgente de dic-2026 (en trámite) los haría aportar: interruptor `decimosAportan` por año.
 * - IR en relación de dependencia: proyección anual con la tabla de personas naturales, menos la
 *   rebaja del 18 % de gastos personales (tope en canastas básicas según cargas), y lo que falta
 *   retener se reparte entre los meses que quedan.
 */
import { NATURAL_PERSON_TABLES, naturalPersonTax, type TaxBracket } from '@/lib/tax-reconciliation';

export const PAYROLL_MODULE = 'nomina';

export type PayrollParams = {
  sbu: number;
  personal: number; // % aporte personal
  patronal: number; // % aporte patronal IESS
  iece: number; // %
  secap: number; // %
  fondosReserva: number; // %
  canasta: number; // canasta familiar básica de enero (USD)
  decimosAportan: boolean;
};

/** Parámetros oficiales por año. Una empresa puede ajustarlos (config/nomina.parametros[año]). */
export const PAYROLL_PARAMS: Record<number, PayrollParams> = {
  2025: { sbu: 470, personal: 9.45, patronal: 11.15, iece: 0.5, secap: 0.5, fondosReserva: 8.33, canasta: 798.31, decimosAportan: false },
  2026: { sbu: 482, personal: 9.45, patronal: 11.15, iece: 0.5, secap: 0.5, fondosReserva: 8.33, canasta: 821.8, decimosAportan: false },
  // SBU 2027 por Decreto Ejecutivo 538. La canasta de enero 2027 aún no existe: se usa la de 2026 hasta actualizarla.
  2027: { sbu: 500, personal: 9.45, patronal: 11.15, iece: 0.5, secap: 0.5, fondosReserva: 8.33, canasta: 821.8, decimosAportan: false },
};

/** Canastas básicas que topan los gastos personales según el número de cargas familiares. */
export const CANASTAS_POR_CARGAS = [7, 9, 11, 14, 17, 20];

export type Region = 'sierra' | 'costa';
export type Pago = 'mensual' | 'acumulado';
export type FondosReserva = 'rol' | 'iess';

/** Gastos personales proyectados por rubro (formulario GP), para la rebaja y el anexo RDEP. */
export type GastosDetalle = { vivienda: number; salud: number; educacion: number; alimentacion: number; vestimenta: number; turismo: number };
export const GASTOS_RUBROS: [keyof GastosDetalle, string][] = [
  ['vivienda', 'Vivienda'],
  ['salud', 'Salud'],
  ['educacion', 'Educación, arte y cultura'],
  ['alimentacion', 'Alimentación'],
  ['vestimenta', 'Vestimenta'],
  ['turismo', 'Turismo'],
];

export type Employee = {
  id: string;
  nombre: string;
  /** Apellidos y nombres por separado: el anexo RDEP los pide así. */
  apellidos?: string;
  nombres?: string;
  gastosDetalle?: GastosDetalle | null;
  cedula: string;
  correo?: string;
  cargo?: string;
  fechaIngreso: string; // YYYY-MM-DD
  fechaSalida?: string | null;
  sueldo: number;
  centroCostoId?: string | null;
  decimoTercero: Pago;
  decimoCuarto: Pago;
  fondosReserva: FondosReserva;
  cargas: number;
  gastosProyectados: number;
  activo: boolean;
};

export type Novedades = {
  dias?: number; // días trabajados (base 30); si no viene, se calculan por ingreso/salida
  horas50?: number;
  horas100?: number;
  otrosIngresos?: number; // bonos y comisiones gravados
  anticipos?: number;
  otrosDescuentos?: number;
};

/** Lo ya pagado y retenido en el año antes de este mes (de los roles aprobados). */
export type YearToDate = { meses: number; gravado: number; aporte: number; retenido: number };

export type PayrollLine = {
  employeeId: string;
  nombre: string;
  cedula: string;
  cargo: string;
  centroCostoId: string;
  dias: number;
  sueldo: number;
  sueldoMes: number;
  horasExtra: number;
  otrosIngresos: number;
  base: number; // materia gravada IESS
  decimoTercero: number;
  decimoCuarto: number;
  vacaciones: number;
  fondosReserva: number;
  decimoTerceroPagado: number;
  decimoCuartoPagado: number;
  fondosReservaPagado: number;
  fondosReservaIess: number;
  totalIngresos: number;
  aportePersonal: number;
  aportePatronal: number;
  retencionIr: number;
  anticipos: number;
  otrosDescuentos: number;
  totalDescuentos: number;
  neto: number;
  ir: IrDetail;
};

export type IrDetail = {
  ingresosProyectados: number;
  aporteProyectado: number;
  baseAnual: number;
  impuestoAnual: number;
  tramo: number;
  rebaja: number;
  topeGastos: number;
  impuestoNeto: number;
  retenidoAntes: number;
  mesesRestantes: number;
  tablaAnio: number;
};

export type PayrollTotals = {
  empleados: number;
  sueldos: number;
  horasExtra: number;
  otrosIngresos: number;
  base: number;
  decimoTercero: number;
  decimoCuarto: number;
  vacaciones: number;
  fondosReserva: number;
  decimoTerceroPagado: number;
  decimoCuartoPagado: number;
  fondosReservaPagado: number;
  fondosReservaIess: number;
  decimoTerceroProvision: number;
  decimoCuartoProvision: number;
  totalIngresos: number;
  aportePersonal: number;
  aportePatronal: number;
  retencionIr: number;
  anticipos: number;
  otrosDescuentos: number;
  neto: number;
  iessPorPagar: number;
  costoEmpresa: number;
};

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const pos = (v: unknown) => Math.max(0, round2(num(v)));

export function paramsFor(year: number, overrides?: Partial<PayrollParams> | null): PayrollParams & { anioBase: number; exacto: boolean } {
  const years = Object.keys(PAYROLL_PARAMS).map(Number).sort((a, b) => a - b);
  const base = years.includes(year) ? year : [...years].reverse().find((y) => y <= year) ?? years[0];
  const merged = { ...PAYROLL_PARAMS[base] };
  if (overrides) {
    for (const key of Object.keys(merged) as Array<keyof PayrollParams>) {
      const v = (overrides as any)[key];
      if (key === 'decimosAportan') {
        if (typeof v === 'boolean') merged.decimosAportan = v;
      } else if (v !== undefined && v !== null && Number.isFinite(Number(v)) && Number(v) >= 0) {
        (merged as any)[key] = Number(v);
      }
    }
  }
  return { ...merged, anioBase: base, exacto: base === year };
}

export const patronalTotal = (p: PayrollParams) => round2(p.patronal + p.iece + p.secap);

function irTable(year: number): { table: TaxBracket[]; tablaAnio: number } {
  const years = Object.keys(NATURAL_PERSON_TABLES).map(Number).sort((a, b) => a - b);
  const tablaAnio = years.includes(year) ? year : [...years].reverse().find((y) => y <= year) ?? years[0];
  return { table: NATURAL_PERSON_TABLES[tablaAnio], tablaAnio };
}

const ymd = (s: string) => {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return { y, m, d };
};
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Días trabajados del mes en base 30 según ingreso y salida. */
export function workedDays(emp: Pick<Employee, 'fechaIngreso' | 'fechaSalida'>, year: number, month: number) {
  const ing = ymd(emp.fechaIngreso);
  const last = daysInMonth(year, month);
  let from = 1;
  let to = 30;
  const key = year * 100 + month;
  const ingKey = ing.y * 100 + ing.m;
  if (ingKey > key) return 0;
  if (ingKey === key) from = Math.min(ing.d, 30);
  if (emp.fechaSalida) {
    const sal = ymd(emp.fechaSalida);
    const salKey = sal.y * 100 + sal.m;
    if (salKey < key) return 0;
    if (salKey === key) to = sal.d >= last ? 30 : Math.min(sal.d, 30);
  }
  return Math.max(0, to - from + 1);
}

/** Días del mes con derecho a fondos de reserva (desde el primer aniversario). */
export function reserveDays(emp: Pick<Employee, 'fechaIngreso'>, year: number, month: number, dias: number) {
  const ing = ymd(emp.fechaIngreso);
  const anivKey = (ing.y + 1) * 100 + ing.m;
  const key = year * 100 + month;
  if (anivKey > key) return 0;
  if (anivKey < key) return dias;
  return Math.max(0, Math.min(dias, 30 - Math.min(ing.d, 30) + 1));
}

/** Retención mensual de IR en relación de dependencia. */
export function incomeTaxWithholding({
  year,
  month,
  baseMes,
  aporteMes,
  sueldoBase,
  aporteBase,
  emp,
  ytd,
  params,
}: {
  year: number;
  month: number;
  baseMes: number;
  aporteMes: number;
  sueldoBase: number;
  aporteBase: number;
  emp: Pick<Employee, 'fechaIngreso' | 'cargas' | 'gastosProyectados'>;
  ytd: YearToDate;
  params: PayrollParams;
}): { retencion: number; detalle: IrDetail } {
  const { table, tablaAnio } = irTable(year);
  const ing = ymd(emp.fechaIngreso);
  const firstMonth = ing.y < year ? 1 : ing.y === year ? ing.m : 13;
  const mesesRestantes = 13 - month;
  // Meses anteriores del año que trabajó pero no tienen rol aprobado en ContabFlow: se asumen
  // iguales al sueldo actual, con su parte del impuesto ya retenida.
  const mesesPrevios = Math.max(0, month - Math.max(firstMonth, 1));
  const sinRol = Math.max(0, mesesPrevios - ytd.meses);
  const futuros = mesesRestantes - 1;
  const ingresosProyectados = round2(ytd.gravado + sueldoBase * sinRol + baseMes + sueldoBase * futuros);
  const aporteProyectado = round2(ytd.aporte + aporteBase * sinRol + aporteMes + aporteBase * futuros);
  const baseAnual = round2(Math.max(0, ingresosProyectados - aporteProyectado));
  const { tax, bracket } = naturalPersonTax(baseAnual, table);
  const cargas = Math.max(0, Math.min(5, Math.round(num(emp.cargas))));
  const topeGastos = round2(CANASTAS_POR_CARGAS[cargas] * params.canasta);
  const rebaja = round2(0.18 * Math.min(pos(emp.gastosProyectados), topeGastos));
  const impuestoNeto = round2(Math.max(0, tax - rebaja));
  const mesesAnio = Math.max(1, 13 - Math.max(firstMonth, 1));
  const retenidoAntes = round2(ytd.retenido + (impuestoNeto * sinRol) / mesesAnio);
  const retencion = round2(Math.max(0, (impuestoNeto - retenidoAntes) / mesesRestantes));
  return {
    retencion,
    detalle: {
      ingresosProyectados,
      aporteProyectado,
      baseAnual,
      impuestoAnual: round2(tax),
      tramo: bracket.from,
      rebaja,
      topeGastos,
      impuestoNeto,
      retenidoAntes,
      mesesRestantes,
      tablaAnio,
    },
  };
}

/** Línea del rol de un empleado. */
export function computeLine(
  emp: Employee,
  year: number,
  month: number,
  novedades: Novedades | undefined,
  params: PayrollParams,
  ytd: YearToDate = { meses: 0, gravado: 0, aporte: 0, retenido: 0 }
): PayrollLine {
  const nov = novedades ?? {};
  const diasAuto = workedDays(emp, year, month);
  const dias = nov.dias === undefined || nov.dias === null ? diasAuto : Math.max(0, Math.min(30, Math.round(num(nov.dias))));
  const sueldo = pos(emp.sueldo);
  const sueldoMes = round2((sueldo * dias) / 30);
  const hora = sueldo / 240;
  const horasExtra = round2(hora * 1.5 * pos(nov.horas50) + hora * 2 * pos(nov.horas100));
  const otrosIngresos = pos(nov.otrosIngresos);
  const base = round2(sueldoMes + horasExtra + otrosIngresos);

  const decimoTercero = round2(base / 12);
  const decimoCuarto = round2(((params.sbu / 12) * dias) / 30);
  const vacaciones = round2(base / 24);
  const diasFr = reserveDays(emp, year, month, dias);
  const fondosReserva = diasFr > 0 ? round2(((base * diasFr) / Math.max(dias, 1)) * (params.fondosReserva / 100)) : 0;

  const baseAportes = round2(base + (params.decimosAportan ? decimoTercero + decimoCuarto : 0));
  const aportePersonal = round2(baseAportes * (params.personal / 100));
  const aportePatronal = round2(baseAportes * (patronalTotal(params) / 100));

  const decimoTerceroPagado = emp.decimoTercero === 'mensual' ? decimoTercero : 0;
  const decimoCuartoPagado = emp.decimoCuarto === 'mensual' ? decimoCuarto : 0;
  const fondosReservaPagado = emp.fondosReserva === 'rol' ? fondosReserva : 0;
  const fondosReservaIess = emp.fondosReserva === 'iess' ? fondosReserva : 0;

  const aporteBase = round2(sueldo * (params.personal / 100));
  const { retencion, detalle } = incomeTaxWithholding({
    year,
    month,
    baseMes: base,
    aporteMes: round2(base * (params.personal / 100)),
    sueldoBase: sueldo,
    aporteBase,
    emp,
    ytd,
    params,
  });

  const totalIngresos = round2(base + decimoTerceroPagado + decimoCuartoPagado + fondosReservaPagado);
  const anticipos = pos(nov.anticipos);
  const otrosDescuentos = pos(nov.otrosDescuentos);
  const totalDescuentos = round2(aportePersonal + retencion + anticipos + otrosDescuentos);
  return {
    employeeId: emp.id,
    nombre: emp.nombre,
    cedula: emp.cedula,
    cargo: emp.cargo ?? '',
    centroCostoId: String(emp.centroCostoId ?? ''),
    dias,
    sueldo,
    sueldoMes,
    horasExtra,
    otrosIngresos,
    base,
    decimoTercero,
    decimoCuarto,
    vacaciones,
    fondosReserva,
    decimoTerceroPagado,
    decimoCuartoPagado,
    fondosReservaPagado,
    fondosReservaIess,
    totalIngresos,
    aportePersonal,
    aportePatronal,
    retencionIr: retencion,
    anticipos,
    otrosDescuentos,
    totalDescuentos,
    neto: round2(totalIngresos - totalDescuentos),
    ir: detalle,
  };
}

export function totalsOf(lines: PayrollLine[]): PayrollTotals {
  const s = (k: keyof PayrollLine) => round2(lines.reduce((acc, l) => acc + Number(l[k] ?? 0), 0));
  const decimoTercero = s('decimoTercero');
  const decimoCuarto = s('decimoCuarto');
  const t = {
    empleados: lines.length,
    sueldos: s('sueldoMes'),
    horasExtra: s('horasExtra'),
    otrosIngresos: s('otrosIngresos'),
    base: s('base'),
    decimoTercero,
    decimoCuarto,
    vacaciones: s('vacaciones'),
    fondosReserva: s('fondosReserva'),
    decimoTerceroPagado: s('decimoTerceroPagado'),
    decimoCuartoPagado: s('decimoCuartoPagado'),
    fondosReservaPagado: s('fondosReservaPagado'),
    fondosReservaIess: s('fondosReservaIess'),
    decimoTerceroProvision: round2(decimoTercero - s('decimoTerceroPagado')),
    decimoCuartoProvision: round2(decimoCuarto - s('decimoCuartoPagado')),
    totalIngresos: s('totalIngresos'),
    aportePersonal: s('aportePersonal'),
    aportePatronal: s('aportePatronal'),
    retencionIr: s('retencionIr'),
    anticipos: s('anticipos'),
    otrosDescuentos: s('otrosDescuentos'),
    neto: s('neto'),
    iessPorPagar: 0,
    costoEmpresa: 0,
  };
  t.iessPorPagar = round2(t.aportePersonal + t.aportePatronal + t.fondosReservaIess);
  t.costoEmpresa = round2(t.base + t.aportePatronal + t.decimoTercero + t.decimoCuarto + t.vacaciones + t.fondosReserva);
  return t;
}

/* ---------- Cuentas y asiento ---------- */

export type PayrollAccountKey =
  | 'sueldos'
  | 'patronal'
  | 'decimoTercero'
  | 'decimoCuarto'
  | 'vacaciones'
  | 'fondosReserva'
  | 'iess'
  | 'retencionIr'
  | 'anticipos'
  | 'decimoTerceroPagar'
  | 'decimoCuartoPagar'
  | 'vacacionesPagar'
  | 'otrosDescuentos'
  | 'sueldosPagar';

export type PayrollAccountDef = {
  key: PayrollAccountKey;
  id: string;
  code: string;
  name: string;
  type: 'EXPENSE' | 'LIABILITY' | 'ASSET';
  /** Nombres equivalentes que ya pueda tener la empresa (normalizados, sin tildes). */
  aliases: string[];
};

export const PAYROLL_ACCOUNTS: PayrollAccountDef[] = [
  { key: 'sueldos', id: 'nomina_sueldos', code: '5210', name: 'Sueldos y salarios', type: 'EXPENSE', aliases: ['sueldos y salarios', 'sueldos'] },
  { key: 'patronal', id: 'nomina_patronal', code: '5220', name: 'Aporte patronal IESS', type: 'EXPENSE', aliases: ['aporte patronal iess', 'aporte patronal'] },
  { key: 'decimoTercero', id: 'nomina_decimo_tercero', code: '5230', name: 'Décimo tercer sueldo', type: 'EXPENSE', aliases: ['decimo tercer sueldo', 'decimo tercero'] },
  { key: 'decimoCuarto', id: 'nomina_decimo_cuarto', code: '5240', name: 'Décimo cuarto sueldo', type: 'EXPENSE', aliases: ['decimo cuarto sueldo', 'decimo cuarto'] },
  { key: 'vacaciones', id: 'nomina_vacaciones', code: '5250', name: 'Vacaciones', type: 'EXPENSE', aliases: ['vacaciones'] },
  { key: 'fondosReserva', id: 'nomina_fondos_reserva', code: '5260', name: 'Fondos de reserva', type: 'EXPENSE', aliases: ['fondos de reserva'] },
  { key: 'anticipos', id: 'nomina_anticipos', code: '1160', name: 'Anticipos a empleados', type: 'ASSET', aliases: ['anticipos a empleados', 'anticipos de sueldos'] },
  { key: 'iess', id: 'nomina_iess_pagar', code: '2210', name: 'IESS por pagar', type: 'LIABILITY', aliases: ['iess por pagar', 'aportes iess por pagar'] },
  {
    key: 'retencionIr',
    id: 'nomina_retencion_ir',
    code: '2215',
    name: 'Retenciones IR en relación de dependencia por enterar',
    type: 'LIABILITY',
    aliases: ['retenciones ir en relacion de dependencia por enterar'],
  },
  { key: 'decimoTerceroPagar', id: 'nomina_decimo_tercero_pagar', code: '2220', name: 'Décimo tercer sueldo por pagar', type: 'LIABILITY', aliases: ['decimo tercer sueldo por pagar', 'decimo tercero por pagar'] },
  { key: 'decimoCuartoPagar', id: 'nomina_decimo_cuarto_pagar', code: '2230', name: 'Décimo cuarto sueldo por pagar', type: 'LIABILITY', aliases: ['decimo cuarto sueldo por pagar', 'decimo cuarto por pagar'] },
  { key: 'vacacionesPagar', id: 'nomina_vacaciones_pagar', code: '2240', name: 'Vacaciones por pagar', type: 'LIABILITY', aliases: ['vacaciones por pagar'] },
  { key: 'otrosDescuentos', id: 'nomina_descuentos_pagar', code: '2260', name: 'Descuentos de nómina por pagar', type: 'LIABILITY', aliases: ['descuentos de nomina por pagar'] },
  { key: 'sueldosPagar', id: 'nomina_sueldos_pagar', code: '2250', name: 'Sueldos por pagar', type: 'LIABILITY', aliases: ['sueldos por pagar'] },
];

export type ResolvedAccount = { id: string; code: string; name: string };
export type PayrollEntryLine = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle: string;
  centroCostoId?: string;
};

/** Asiento del rol aprobado: gastos por centro de costo; pasivos y anticipos sin centro. */
export function buildPayrollEntry(lines: PayrollLine[], accounts: Record<PayrollAccountKey, ResolvedAccount>, periodo: string): PayrollEntryLine[] {
  const t = totalsOf(lines);
  const out: PayrollEntryLine[] = [];
  const gastos: Array<[PayrollAccountKey, keyof PayrollLine, string]> = [
    ['sueldos', 'base', 'Sueldos, horas extra y otros ingresos'],
    ['patronal', 'aportePatronal', 'Aporte patronal IESS'],
    ['decimoTercero', 'decimoTercero', 'Décimo tercer sueldo'],
    ['decimoCuarto', 'decimoCuarto', 'Décimo cuarto sueldo'],
    ['vacaciones', 'vacaciones', 'Provisión de vacaciones'],
    ['fondosReserva', 'fondosReserva', 'Fondos de reserva'],
  ];
  for (const [key, field, detalle] of gastos) {
    const byCenter = new Map<string, number>();
    for (const l of lines) byCenter.set(l.centroCostoId, round2((byCenter.get(l.centroCostoId) ?? 0) + Number(l[field] ?? 0)));
    for (const [centro, amount] of byCenter) {
      if (amount <= 0) continue;
      const a = accounts[key];
      out.push({ accountId: a.id, accountCode: a.code, accountName: a.name, debe: amount, haber: 0, detalle: `${detalle} ${periodo}`, ...(centro ? { centroCostoId: centro } : {}) });
    }
  }
  const pasivos: Array<[PayrollAccountKey, number, string]> = [
    ['iess', t.iessPorPagar, 'Aportes personal y patronal' + (t.fondosReservaIess ? ' y fondos de reserva' : '')],
    ['retencionIr', t.retencionIr, 'Retención IR relación de dependencia'],
    ['anticipos', t.anticipos, 'Descuento de anticipos'],
    ['otrosDescuentos', t.otrosDescuentos, 'Otros descuentos'],
    ['decimoTerceroPagar', t.decimoTerceroProvision, 'Provisión décimo tercero'],
    ['decimoCuartoPagar', t.decimoCuartoProvision, 'Provisión décimo cuarto'],
    ['vacacionesPagar', t.vacaciones, 'Provisión de vacaciones'],
    ['sueldosPagar', t.neto, 'Neto a pagar a empleados'],
  ];
  for (const [key, amount, detalle] of pasivos) {
    if (amount <= 0) continue;
    const a = accounts[key];
    out.push({ accountId: a.id, accountCode: a.code, accountName: a.name, debe: 0, haber: amount, detalle: `${detalle} ${periodo}` });
  }
  // Un rol con neto negativo (descuentos mayores a los ingresos) no se contabiliza: lo frena validatePayroll.
  return out;
}

/** Errores que impiden aprobar un rol. */
export function validatePayroll(lines: PayrollLine[]): string | null {
  if (!lines.length) return 'El rol no tiene empleados.';
  const negativo = lines.find((l) => l.neto < 0);
  if (negativo) return `El neto de ${negativo.nombre} es negativo: los descuentos superan los ingresos del mes.`;
  return null;
}

/* ---------- Ficha ---------- */

const CEDULA = /^\d{10}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Cédula ecuatoriana: provincia y dígito verificador (módulo 10). */
export function validCedula(cedula: string) {
  if (!CEDULA.test(cedula)) return false;
  const prov = Number(cedula.slice(0, 2));
  if (!((prov >= 1 && prov <= 24) || prov === 30)) return false;
  if (Number(cedula[2]) >= 6) return false;
  const coef = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  const sum = coef.reduce((acc, c, i) => {
    const v = Number(cedula[i]) * c;
    return acc + (v > 9 ? v - 9 : v);
  }, 0);
  return (10 - (sum % 10)) % 10 === Number(cedula[9]);
}

export function sanitizeEmployee(input: any): { employee: Omit<Employee, 'id'> } | { error: string } {
  const apellidos = String(input?.apellidos ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const nombres = String(input?.nombres ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const nombre = apellidos && nombres ? `${apellidos} ${nombres}` : String(input?.nombre ?? '').trim().slice(0, 120);
  const detalle = GASTOS_RUBROS.reduce((acc, [k]) => ({ ...acc, [k]: pos(input?.gastosDetalle?.[k]) }), {} as GastosDetalle);
  const totalDetalle = round2(Object.values(detalle).reduce((s, v) => s + v, 0));
  const cedula = String(input?.cedula ?? '').replace(/\D/g, '');
  const fechaIngreso = String(input?.fechaIngreso ?? '').trim();
  const fechaSalida = String(input?.fechaSalida ?? '').trim() || null;
  const sueldo = round2(num(input?.sueldo));
  if (!nombre) return { error: 'Escribe los apellidos y los nombres.' };
  if (!validCedula(cedula)) return { error: 'La cédula no es válida (10 dígitos con dígito verificador).' };
  if (!FECHA.test(fechaIngreso)) return { error: 'La fecha de ingreso es obligatoria.' };
  if (fechaSalida && (!FECHA.test(fechaSalida) || fechaSalida < fechaIngreso)) return { error: 'La fecha de salida no puede ser anterior al ingreso.' };
  if (sueldo <= 0) return { error: 'El sueldo debe ser mayor que cero.' };
  const correo = String(input?.correo ?? '').trim().toLowerCase().slice(0, 120);
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return { error: 'El correo del empleado no es válido.' };
  const pick = <T extends string>(v: unknown, ok: readonly T[], def: T): T => (ok.includes(v as T) ? (v as T) : def);
  return {
    employee: {
      nombre,
      ...(apellidos && nombres ? { apellidos, nombres } : {}),
      cedula,
      correo,
      cargo: String(input?.cargo ?? '').trim().slice(0, 80),
      fechaIngreso,
      fechaSalida,
      sueldo,
      centroCostoId: String(input?.centroCostoId ?? '').trim() || null,
      decimoTercero: pick(input?.decimoTercero, ['mensual', 'acumulado'] as const, 'acumulado'),
      decimoCuarto: pick(input?.decimoCuarto, ['mensual', 'acumulado'] as const, 'acumulado'),
      fondosReserva: pick(input?.fondosReserva, ['rol', 'iess'] as const, 'rol'),
      cargas: Math.max(0, Math.min(5, Math.round(num(input?.cargas)))),
      // Con detalle por rubro, el total proyectado es la suma (una sola fuente para la rebaja y el RDEP).
      gastosProyectados: totalDetalle > 0 ? totalDetalle : pos(input?.gastosProyectados),
      gastosDetalle: totalDetalle > 0 ? detalle : null,
      activo: input?.activo !== false,
    },
  };
}

export function sanitizeNovedades(input: any): Novedades {
  const out: Novedades = {};
  if (input?.dias !== undefined && input?.dias !== null && input?.dias !== '') out.dias = Math.max(0, Math.min(30, Math.round(num(input.dias))));
  for (const k of ['horas50', 'horas100', 'otrosIngresos', 'anticipos', 'otrosDescuentos'] as const) {
    const v = pos(input?.[k]);
    if (v > 0) out[k] = v;
  }
  return out;
}

/** Empleados que entran en el rol del mes: activos o con salida dentro o después del mes, ya ingresados. */
export function inPayroll(emp: Employee, year: number, month: number) {
  return workedDays(emp, year, month) > 0 && (emp.activo || !!emp.fechaSalida);
}

export const periodId = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const lastDayOf = (year: number, month: number) => `${periodId(year, month)}-${String(daysInMonth(year, month)).padStart(2, '0')}`;

/** Periodo del décimo cuarto que termina en el mes de pago (Sierra/Amazonía: ago–jul; Costa/Galápagos: mar–feb). */
export function decimoCuartoPeriod(region: Region, year: number) {
  return region === 'costa'
    ? { desde: `${year - 1}-03`, hasta: `${year}-02`, pagoHasta: `${year}-03-15` }
    : { desde: `${year - 1}-08`, hasta: `${year}-07`, pagoHasta: `${year}-08-15` };
}
/** Periodo del décimo tercero: diciembre del año anterior a noviembre; se paga hasta el 24 de diciembre. */
export const decimoTerceroPeriod = (year: number) => ({ desde: `${year - 1}-12`, hasta: `${year}-11`, pagoHasta: `${year}-12-24` });
