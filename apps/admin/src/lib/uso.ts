/**
 * Analítica de uso (ítem 58, prototipo p58 aprobado). Funciones puras: qué se registra,
 * los hitos de activación y los cálculos del panel /uso (antes /admin/uso en la app de clientes, retirado en el PR #83).
 *
 * Qué se registra: el tipo de acción, la empresa y el usuario por su id interno, y el día.
 * Nunca montos, RUC, nombres de clientes o proveedores ni contenido de comprobantes.
 * Todo queda en Firestore (usage_daily, usage_companies) y se borra a los 13 meses.
 */
/* Fecha en Ecuador (America/Guayaquil), igual que src/lib/fecha-ecuador.ts de la raíz. */
export function hoyEcuador(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}

export const USAGE_EVENTS = [
  'empresa_creada',
  'datos_fiscales',
  'firma_cargada',
  'factura_autorizada',
  'compras_importadas',
  'declaracion_104',
  'declaracion_103',
  'nomina_aprobada',
  'pago',
] as const;
export type UsageEvent = (typeof USAGE_EVENTS)[number];

export const MILESTONES = [
  { key: 'empresa', label: 'Empresa creada' },
  { key: 'datos', label: 'Datos fiscales completos' },
  { key: 'firma', label: 'Firma electrónica cargada' },
  { key: 'factura', label: 'Primera factura autorizada' },
  { key: 'compras', label: 'Compras importadas del SRI' },
  { key: 'declaracion', label: 'Primera declaración (104 o 103)' },
  { key: 'pago', label: 'Pagó un plan' },
] as const;
export type MilestoneKey = (typeof MILESTONES)[number]['key'];

/** Qué hito marca cada acción la primera vez. La nómina se cuenta pero no es un hito. */
export const EVENT_MILESTONE: Partial<Record<UsageEvent, MilestoneKey>> = {
  empresa_creada: 'empresa',
  datos_fiscales: 'datos',
  firma_cargada: 'firma',
  factura_autorizada: 'factura',
  compras_importadas: 'compras',
  declaracion_104: 'declaracion',
  declaracion_103: 'declaracion',
  pago: 'pago',
};

export const RETENTION_MONTHS = 13;
export const PERIODS = [7, 30, 90] as const;
export const SEGMENTS = ['todas', 'piloto', 'prueba', 'pagando'] as const;
export type Segment = (typeof SEGMENTS)[number];

export function isUsageEvent(value: unknown): value is UsageEvent {
  return typeof value === 'string' && (USAGE_EVENTS as readonly string[]).includes(value);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Primer día que se conserva: hoy menos 13 meses. Lo anterior se borra. */
export function retentionCutoff(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - RETENTION_MONTHS);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/** Días de datos diarios que necesita el panel: el periodo, 14 días para «activas» y 28 para la retención. */
export function windowDays(periodDays: number) {
  return Math.max(periodDays, 14, 63);
}

export type CompanyUsage = {
  companyId: string;
  nombre: string;
  plan: string;
  /** El plan pagado está vigente (no es prueba ni está vencido). */
  pagando: boolean;
  createdDay: string;
  /** Día de cada hito alcanzado (AAAA-MM-DD). */
  milestones: Partial<Record<MilestoneKey, string>>;
  lastActiveDay: string | null;
  /** Código de invitación con que se registró (piloto), si lo hubo. */
  origin: string | null;
  /** Días con al menos un ingreso, dentro de la ventana cargada. */
  activeDays: string[];
  /** Acciones registradas por día (suma de todos los tipos), dentro de la ventana cargada. */
  actionsByDay: Record<string, number>;
  ownerEmail?: string | null;
};

export type Health = 'activa' | 'nueva' | 'en_riesgo' | 'dormida';

/**
 * Salud de una empresa:
 * - dormida: 14 días o más sin que nadie entre;
 * - en riesgo: 7 a 13 días sin entrar, o sin firma electrónica desde el 5.º día;
 * - nueva: menos de 7 días desde que se creó;
 * - activa: el resto.
 */
export function healthOf(c: CompanyUsage, today: string): { estado: Health; motivo: string } {
  const edad = Math.max(diasEntre(c.createdDay, today), 0);
  const sinEntrar = Math.max(diasEntre(c.lastActiveDay ?? c.createdDay, today), 0);
  if (sinEntrar >= 14) return { estado: 'dormida', motivo: `${sinEntrar} días sin entrar` };
  if (sinEntrar >= 7) return { estado: 'en_riesgo', motivo: `${sinEntrar} días sin entrar` };
  // Si ya autorizó facturas o pagó, la firma existe aunque su hito no se haya registrado.
  if (!c.milestones.firma && !c.milestones.factura && !c.milestones.pago && edad >= 5) return { estado: 'en_riesgo', motivo: `Sin firma electrónica al día ${edad}` };
  if (edad < 7) return { estado: 'nueva', motivo: `Creada hace ${edad} ${edad === 1 ? 'día' : 'días'}` };
  return { estado: 'activa', motivo: 'Entra con regularidad' };
}

const SUGERENCIAS: Record<MilestoneKey, string> = {
  empresa: '',
  datos: 'Le faltan los datos fiscales. Escríbele con el enlace a la guía de primeros pasos.',
  firma: 'Le falta la firma electrónica. Escríbele con el enlace a la ayuda «Cargar tu firma».',
  factura: 'Todavía no autoriza su primera factura. Ofrécele una llamada corta para emitirla juntos.',
  compras: 'No ha importado compras del SRI. Muéstrale «Comprobantes recibidos»: es lo que más tiempo le ahorra.',
  declaracion: 'Aún no genera una declaración. Recuérdale su vencimiento y cómo sale el 104 desde sus datos.',
  pago: 'Ya usa lo principal: es buen momento para ofrecerle el plan.',
};

/** Siguiente hito pendiente y qué hacer para que lo alcance. */
export function nextStep(c: CompanyUsage): { hito: MilestoneKey; sugerencia: string } | null {
  const pendiente = MILESTONES.find((m) => m.key !== 'empresa' && !c.milestones[m.key]);
  return pendiente ? { hito: pendiente.key, sugerencia: SUGERENCIAS[pendiente.key] } : null;
}

export function inSegment(c: CompanyUsage, segment: Segment) {
  if (segment === 'piloto') return Boolean(c.origin);
  if (segment === 'prueba') return c.plan === 'trial';
  if (segment === 'pagando') return c.pagando;
  return true;
}

export type FunnelStep = { key: MilestoneKey; label: string; count: number; pct: number };

/** Embudo de las empresas creadas en el periodo: cuántas alcanzaron cada hito (en cualquier momento). */
export function buildFunnel(created: CompanyUsage[]): { steps: FunnelStep[]; mayorCaida: MilestoneKey | null } {
  const total = created.length;
  const steps = MILESTONES.map((m) => {
    const count = m.key === 'empresa' ? total : created.filter((c) => Boolean(c.milestones[m.key])).length;
    return { key: m.key, label: m.label, count, pct: total ? Math.round((count / total) * 100) : 0 };
  });
  let mayorCaida: MilestoneKey | null = null;
  let peor = 0;
  for (let i = 1; i < steps.length; i++) {
    const caida = steps[i - 1].count - steps[i].count;
    if (caida > peor) {
      peor = caida;
      mayorCaida = steps[i].key;
    }
  }
  return { steps, mayorCaida };
}

/** Lunes de la semana de un día (AAAA-MM-DD). */
export function mondayOf(day: string) {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 domingo
  return addDays(day, -((dow + 6) % 7));
}

export type Cohort = { semana: string; empresas: number; semanas: (number | null)[] };

/**
 * Retención por cohorte semanal de alta. Semana k (1..4) de cada empresa: días 7(k-1) a 7k-1
 * desde que se creó. Cuenta como «volvió» si alguien entró al menos una vez esa semana.
 * null cuando la semana todavía no empieza para ninguna empresa de la cohorte.
 */
export function buildCohorts(companies: CompanyUsage[], today: string, cohorts = 4, weeks = 4): Cohort[] {
  const lastMonday = mondayOf(today);
  const out: Cohort[] = [];
  for (let i = cohorts - 1; i >= 0; i--) {
    const semana = addDays(lastMonday, -7 * i);
    const fin = addDays(semana, 6);
    const grupo = companies.filter((c) => c.createdDay >= semana && c.createdDay <= fin);
    const semanas = Array.from({ length: weeks }, (_, k) => {
      const elegibles = grupo.filter((c) => addDays(c.createdDay, 7 * k) <= today);
      if (!elegibles.length) return null;
      const volvieron = elegibles.filter((c) => {
        const desde = addDays(c.createdDay, 7 * k);
        const hasta = addDays(c.createdDay, 7 * k + 6);
        return c.activeDays.some((d) => d >= desde && d <= hasta);
      }).length;
      return Math.round((volvieron / elegibles.length) * 100);
    });
    out.push({ semana, empresas: grupo.length, semanas });
  }
  return out;
}

/** Días desde que se creó la empresa hasta su primer valor: compras importadas o una declaración. */
export function timeToValue(c: CompanyUsage): number | null {
  const fechas = [c.milestones.compras, c.milestones.declaracion].filter(Boolean) as string[];
  if (!fechas.length) return null;
  return Math.max(diasEntre(c.createdDay, fechas.sort()[0]), 0);
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
}

export type UsageRow = {
  companyId: string;
  nombre: string;
  plan: string;
  origin: string | null;
  createdDay: string;
  lastActiveDay: string | null;
  hitos: number;
  milestones: Partial<Record<MilestoneKey, string>>;
  acciones: number;
  salud: Health;
  motivo: string;
  sugerencia: string | null;
  ownerEmail: string | null;
};

export type UsageReport = {
  hoy: string;
  periodo: number;
  segmento: Segment;
  hayPiloto: boolean;
  kpis: {
    total: number;
    activas7: number;
    activasSemanaAnterior: number;
    medianaPrimerValor: number | null;
    conPrimerValor: number;
    enRiesgo: number;
    dormidas: number;
    pruebasTerminadas: number;
    pruebasPagadas: number;
  };
  embudo: { creadas: number; steps: FunnelStep[]; mayorCaida: MilestoneKey | null };
  cohortes: Cohort[];
  filas: UsageRow[];
};

/**
 * Arma todo el panel. trialDays: duración de la prueba (para saber qué pruebas terminaron
 * en el periodo, aunque la empresa ya haya pagado y cambiado de plan).
 */
export function buildUsageReport(input: {
  companies: CompanyUsage[];
  today: string;
  periodDays: number;
  segment: Segment;
  trialDays: number;
}): UsageReport {
  const { today, periodDays, segment, trialDays } = input;
  const desde = addDays(today, -(periodDays - 1));
  const companies = input.companies.filter((c) => inSegment(c, segment));
  const activoEntre = (c: CompanyUsage, a: string, b: string) => c.activeDays.some((d) => d >= a && d <= b);

  const salud = new Map(companies.map((c) => [c.companyId, healthOf(c, today)]));
  const creadas = companies.filter((c) => c.createdDay >= desde && c.createdDay <= today);
  const ttv = companies.map(timeToValue).filter((v): v is number => v !== null);
  const terminadas = companies.filter((c) => {
    const fin = addDays(c.createdDay, trialDays);
    return fin >= desde && fin <= today;
  });

  const filas: UsageRow[] = companies
    .map((c) => {
      const h = salud.get(c.companyId)!;
      const acciones = Object.entries(c.actionsByDay)
        .filter(([d]) => d >= desde && d <= today)
        .reduce((s, [, n]) => s + n, 0);
      return {
        companyId: c.companyId,
        nombre: c.nombre,
        plan: c.plan,
        origin: c.origin,
        createdDay: c.createdDay,
        lastActiveDay: c.lastActiveDay,
        hitos: MILESTONES.filter((m) => m.key !== 'empresa' && c.milestones[m.key]).length,
        milestones: c.milestones,
        acciones,
        salud: h.estado,
        motivo: h.motivo,
        sugerencia: h.estado === 'en_riesgo' || h.estado === 'dormida' ? nextStep(c)?.sugerencia ?? null : null,
        ownerEmail: c.ownerEmail ?? null,
      };
    })
    .sort((a, b) => ORDEN_SALUD[a.salud] - ORDEN_SALUD[b.salud] || (b.lastActiveDay ?? '').localeCompare(a.lastActiveDay ?? ''));

  const funnel = buildFunnel(creadas);
  return {
    hoy: today,
    periodo: periodDays,
    segmento: segment,
    hayPiloto: input.companies.some((c) => Boolean(c.origin)),
    kpis: {
      total: companies.length,
      activas7: companies.filter((c) => activoEntre(c, addDays(today, -6), today)).length,
      activasSemanaAnterior: companies.filter((c) => activoEntre(c, addDays(today, -13), addDays(today, -7))).length,
      medianaPrimerValor: median(ttv),
      conPrimerValor: ttv.length,
      enRiesgo: [...salud.values()].filter((h) => h.estado === 'en_riesgo').length,
      dormidas: [...salud.values()].filter((h) => h.estado === 'dormida').length,
      pruebasTerminadas: terminadas.length,
      pruebasPagadas: terminadas.filter((c) => Boolean(c.milestones.pago)).length,
    },
    embudo: { creadas: creadas.length, ...funnel },
    cohortes: buildCohorts(companies, today),
    filas,
  };
}

const ORDEN_SALUD: Record<Health, number> = { en_riesgo: 0, dormida: 1, nueva: 2, activa: 3 };

/** CSV del panel (separado por punto y coma, como lo abre Excel en español). Sin datos de negocio. */
export function usageCsv(filas: UsageRow[]): string {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    // Un nombre que empieza con = + - @ se abriría en Excel como fórmula.
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cab = ['Empresa', 'Plan', 'Origen', 'Creada', 'Último ingreso', 'Salud', 'Motivo', 'Acciones', ...MILESTONES.slice(1).map((m) => m.label)];
  const lineas = filas.map((f) =>
    [f.nombre, f.plan, f.origin ?? 'Registro directo', f.createdDay, f.lastActiveDay ?? '', f.salud, f.motivo, f.acciones, ...MILESTONES.slice(1).map((m) => f.milestones[m.key] ?? '')]
      .map(esc)
      .join(';')
  );
  return [cab.map(esc).join(';'), ...lineas].join('\n');
}
