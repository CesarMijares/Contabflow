import { hoyEcuador } from '@/lib/fecha-ecuador';

/**
 * Calendario de vencimientos tributarios por noveno dígito del RUC (punto 46).
 * Adaptado al Calendario Tributario SRI 2027 (actualización 24-dic-2026,
 * boletín 065 del 28-dic-2026): https://www.sri.gob.ec/calendario-responsabilidades-tributarias
 *
 * Regla del SRI: la fecha ordinaria va del 10 al 28 según el noveno dígito
 * (1 → 10, 2 → 12, … 9 → 26, 0 → 28). Si cae en fin de semana o feriado nacional
 * pasa al siguiente día hábil; si ese traslado cambia de mes, se adelanta al último
 * día hábil del mes original.
 *
 * Es una ayuda para no olvidar fechas: el SRI puede ampliar plazos o aplicar casos
 * especiales (contribuyentes especiales, prórrogas), por eso los avisos piden
 * confirmar en SRI en línea.
 */

/**
 * Feriados nacionales de descanso obligatorio (Viceministerio de Turismo, calendario 2026–2030).
 * ACTUALIZAR cada año. En 2027 algunas fuentes dan el 24-dic como traslado de Navidad y otras
 * no: se deja fuera, porque así la fecha calculada es la más temprana (la opción segura).
 */
export const FERIADOS_NACIONALES = new Set([
  // 2026
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-04-03', '2026-05-01', '2026-05-25',
  '2026-08-10', '2026-10-09', '2026-11-02', '2026-11-03', '2026-12-25',
  // 2027
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-04-30', '2027-05-24',
  '2027-08-09', '2027-10-08', '2027-11-01', '2027-11-02', '2027-12-25',
]);
export const ULTIMO_ANIO_CON_FERIADOS = 2027;

export type ObligationKind =
  | 'iva_mensual' | 'iva_semestral' | 'retenciones' | 'retenciones_semestral'
  | 'ats_mensual' | 'ats_semestral' | 'renta' | 'rdep' | 'anticipo_utilidades'
  | 'agp' | 'rebefics' | 'adi' | 'patrimonial' | 'opr_ipt' | 'ict' | 'isd_anual'
  | 'proyeccion_gastos';

export type TaxProfile = {
  ruc: string;
  contribuyente_rimpe?: boolean;
  negocio_popular?: boolean;
  agente_retencion?: boolean;
  obligado_contabilidad?: boolean;
  /** Banderas opcionales (config/obligaciones): solo si constan, se avisa. */
  empleador_rdep?: boolean;
  anexo_gastos_personales?: boolean;
  rebefics?: boolean;
  adi?: boolean;
  declaracion_patrimonial?: boolean;
  opr_ipt?: boolean;
  ict?: boolean;
  isd_anual?: boolean;
  proyeccion_gastos?: boolean;
};

export type Deadline = {
  id: string;
  kind: ObligationKind;
  titulo: string;
  periodo: string;
  vence: string;
  diasRestantes: number;
};

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAY_MS = 86_400_000;

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const toDate = (fecha: string) => new Date(`${fecha}T12:00:00Z`);
const shift = (fecha: string, days: number) => toDate(fecha).getTime() + days * DAY_MS;

export function novenoDigito(ruc: string): number | null {
  const digits = String(ruc || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  return Number(digits[8]);
}

export function diaOrdinario(digito: number) {
  return digito === 0 ? 28 : 10 + (digito - 1) * 2;
}

export function esHabil(fecha: string) {
  const dow = toDate(fecha).getUTCDay();
  return dow !== 0 && dow !== 6 && !FERIADOS_NACIONALES.has(fecha);
}

/** Fecha de vencimiento real para un mes (1–12) y un noveno dígito. */
/** Traslado SRI: siguiente día hábil; si cambia de mes, último día hábil del mes. */
export function trasladarAHabil(ordinaria: string) {
  const mes = Number(ordinaria.slice(5, 7));
  let fecha = ordinaria;
  while (!esHabil(fecha)) fecha = new Date(shift(fecha, 1)).toISOString().slice(0, 10);
  if (Number(fecha.slice(5, 7)) !== mes) {
    fecha = ordinaria;
    while (!esHabil(fecha)) fecha = new Date(shift(fecha, -1)).toISOString().slice(0, 10);
  }
  return fecha;
}

export function fechaVencimiento(anio: number, mes: number, digito: number) {
  return trasladarAHabil(iso(anio, mes, diaOrdinario(digito)));
}

/** RDEP 2027: fechas especiales por noveno dígito (ene/feb), con traslado a hábil. */
const RDEP_2027: Record<number, string> = {
  1: '2027-01-21', 2: '2027-01-23', 3: '2027-01-25', 4: '2027-01-27', 5: '2027-01-29',
  6: '2027-01-31', 7: '2027-02-01', 8: '2027-02-03', 9: '2027-02-05', 0: '2027-02-07',
};
export function fechaRdep(anio: number, digito: number): string | null {
  if (anio !== 2027) return null;
  const ordinaria = RDEP_2027[digito];
  return ordinaria ? trasladarAHabil(ordinaria) : null;
}

/** Tercer dígito 6 (público) o 9 (privado): sociedad. Menor a 6: persona natural. */
export const esSociedad = (ruc: string) => ['6', '9'].includes(String(ruc).replace(/\D/g, '')[2] ?? '');

/** Obligaciones probables según el perfil fiscal guardado. La ficha RUC manda. */
export function obligaciones(perfil: TaxProfile): ObligationKind[] {
  const kinds: ObligationKind[] = [];
  if (!perfil.negocio_popular) {
    const semestral = Boolean(perfil.contribuyente_rimpe);
    kinds.push(semestral ? 'iva_semestral' : 'iva_mensual');
    if (perfil.agente_retencion || perfil.obligado_contabilidad || esSociedad(perfil.ruc)) {
      kinds.push(semestral ? 'retenciones_semestral' : 'retenciones');
    }
    if (perfil.obligado_contabilidad || esSociedad(perfil.ruc) || semestral) kinds.push(semestral ? 'ats_semestral' : 'ats_mensual');
  }
  kinds.push('renta');
  if (perfil.empleador_rdep || perfil.obligado_contabilidad || esSociedad(perfil.ruc)) kinds.push('rdep');
  if (esSociedad(perfil.ruc)) kinds.push('anticipo_utilidades');
  if (perfil.anexo_gastos_personales) kinds.push('agp');
  if (perfil.rebefics) kinds.push('rebefics');
  if (perfil.adi) kinds.push('adi');
  if (perfil.declaracion_patrimonial) kinds.push('patrimonial');
  if (perfil.opr_ipt) kinds.push('opr_ipt');
  if (perfil.ict) kinds.push('ict');
  if (perfil.isd_anual) kinds.push('isd_anual');
  if (perfil.proyeccion_gastos) kinds.push('proyeccion_gastos');
  return kinds;
}

const addMonths = (anio: number, mes: number, n: number) => {
  const total = anio * 12 + (mes - 1) + n;
  return { anio: Math.floor(total / 12), mes: (total % 12) + 1 };
};

/** Vencimientos cuya fecha cae en un mes (1–12). `diasRestantes` es negativo si ya pasó. */
export function vencimientosDelMes(perfil: TaxProfile, anio: number, mes: number, { hoy = new Date() } = {}): Deadline[] {
  const digito = novenoDigito(perfil.ruc);
  if (digito === null || anio > ULTIMO_ANIO_CON_FERIADOS) return [];
  const hoyIso = hoyEcuador(hoy);
  const venceOrdinario = fechaVencimiento(anio, mes, digito);
  const result: Deadline[] = [];
  const add = (kind: ObligationKind, titulo: string, periodo: string, vence = venceOrdinario) => {
    if (Number(vence.slice(0, 4)) !== anio || Number(vence.slice(5, 7)) !== mes) return;
    const diasRestantes = Math.round((toDate(vence).getTime() - toDate(hoyIso).getTime()) / DAY_MS);
    result.push({ id: `${kind}-${periodo.replace(/\s+/g, '-')}`, kind, titulo, periodo, vence, diasRestantes });
  };
  const ejercicio = `ejercicio ${anio - 1}`;

  for (const kind of obligaciones(perfil)) {
    if (kind === 'iva_mensual' || kind === 'retenciones') {
      const per = addMonths(anio, mes, -1);
      const periodo = `${MESES[per.mes - 1]} ${per.anio}`;
      add(kind, kind === 'iva_mensual' ? `Declaración de IVA (104) de ${periodo}` : `Retenciones en la fuente (103) de ${periodo}`, periodo);
    } else if (kind === 'ats_mensual') {
      const per = addMonths(anio, mes, -2);
      const periodo = `${MESES[per.mes - 1]} ${per.anio}`;
      add(kind, `Anexo Transaccional Simplificado (ATS) de ${periodo}`, periodo);
    } else if ((kind === 'iva_semestral' || kind === 'retenciones_semestral') && (mes === 1 || mes === 7)) {
      const periodo = mes === 7 ? `enero–junio ${anio}` : `julio–diciembre ${anio - 1}`;
      add(kind, kind === 'iva_semestral'
        ? `Declaración semestral de IVA de ${periodo}`
        : `Retenciones en la fuente semestral (103) de ${periodo}`, periodo);
    } else if (kind === 'ats_semestral' && (mes === 2 || mes === 8)) {
      const periodo = mes === 8 ? `enero–junio ${anio}` : `julio–diciembre ${anio - 1}`;
      add(kind, `ATS semestral de ${periodo}`, periodo);
    } else if (kind === 'renta') {
      // SRI 2027: PN régimen general marzo; sociedades (incl. RIMPE emprendedor)
      // abril; PN RIMPE (incl. negocio popular) mayo. Nota boletín 065: PN RIMPE
      // no categorizadas al 31-dic-2026 declaran hasta marzo 2027 (confirmar en SRI).
      const mesRenta = esSociedad(perfil.ruc) ? 4
        : (perfil.contribuyente_rimpe || perfil.negocio_popular) ? 5 : 3;
      if (mes === mesRenta) add(kind, `Impuesto a la renta del ${ejercicio}`, ejercicio);
    } else if (kind === 'rdep' && (mes === 1 || mes === 2)) {
      const vence = fechaRdep(anio, digito);
      if (vence) add(kind, `Anexo RDEP del ${ejercicio}`, ejercicio, vence);
    } else if (kind === 'anticipo_utilidades' && anio === 2027 && [8, 9, 10].includes(mes)) {
      const cuota = mes - 7;
      add(kind, `Anticipo por utilidades no distribuidas, cuota ${cuota} de 3`, `cuota ${cuota} ${anio}`);
    } else if (kind === 'agp' && mes === 2) {
      add(kind, `Anexo de gastos personales (AGP) del ${ejercicio}`, ejercicio);
    } else if (kind === 'rebefics' && mes === 2) {
      add(kind, `Anexo REBEFICS del ${ejercicio}`, ejercicio);
    } else if (kind === 'adi' && mes === 5) {
      add(kind, `Anexo de dividendos (ADI) del ${ejercicio}`, ejercicio);
    } else if (kind === 'patrimonial' && mes === 5) {
      add(kind, `Declaración patrimonial del ${ejercicio}`, ejercicio);
    } else if (kind === 'opr_ipt' && mes === (esSociedad(perfil.ruc) ? 6 : 5)) {
      add(kind, `Anexo OPR/IPT del ${ejercicio}`, ejercicio);
    } else if (kind === 'ict' && mes === 7) {
      add(kind, `Informe de cumplimiento tributario (ICT) del ${ejercicio}`, ejercicio);
    } else if (kind === 'isd_anual' && mes === 4) {
      add(kind, `Declaración anual de ISD del ${ejercicio}`, ejercicio);
    } else if (kind === 'proyeccion_gastos' && [2, 6, 9].includes(mes)) {
      const vence = mes === 2 ? trasladarAHabil(iso(anio, 2, 28)) : venceOrdinario;
      add(kind, mes === 2 ? `Proyección de gastos personales ${anio}` : `Actualización de proyección de gastos personales ${anio}`, `${anio}`, vence);
    }
  }
  return result;
}

/** Vencimientos de los próximos `horizonteDias` días (incluye los de hoy). */
export function proximosVencimientos(perfil: TaxProfile, { hoy = new Date(), horizonteDias = 45 } = {}): Deadline[] {
  const [anioHoy, mesHoy] = hoyEcuador(hoy).split('-').map(Number);
  const result: Deadline[] = [];
  for (let n = 0; n <= 2; n += 1) {
    const { anio, mes } = addMonths(anioHoy, mesHoy, n);
    for (const v of vencimientosDelMes(perfil, anio, mes, { hoy })) {
      if (v.diasRestantes >= 0 && v.diasRestantes <= horizonteDias) result.push(v);
    }
  }
  return result.sort((a, b) => a.vence.localeCompare(b.vence));
}

/** Feriados nacionales de un mes (1–12), como AAAA-MM-DD. */
export function feriadosDelMes(anio: number, mes: number): string[] {
  const prefijo = `${anio}-${String(mes).padStart(2, '0')}-`;
  return [...FERIADOS_NACIONALES].filter((f) => f.startsWith(prefijo)).sort();
}

/** Si la fecha ordinaria se movió, explica por qué (fin de semana o feriado). */
export function motivoTraslado(anio: number, mes: number, digito: number): string | null {
  const dia = diaOrdinario(digito);
  const ordinaria = iso(anio, mes, dia);
  const vence = fechaVencimiento(anio, mes, digito);
  if (vence === ordinaria) return null;
  const dow = toDate(ordinaria).getUTCDay();
  const causa = dow === 0 ? 'cae domingo' : dow === 6 ? 'cae sábado' : 'es feriado';
  const destino = `${DIAS[toDate(vence).getUTCDay()]} ${Number(vence.slice(8, 10))}`;
  return `El ${dia} ${causa}: el SRI lo pasa al ${destino}.`;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Nombre corto para etiquetas: «IVA (104) nov». */
export function tituloCorto(v: Pick<Deadline, 'kind' | 'periodo'>): string {
  const mesCorto = (periodo: string) => {
    const m = MESES.findIndex((nombre) => periodo.startsWith(nombre));
    return m >= 0 ? ` ${MESES[m].slice(0, 3)}` : '';
  };
  switch (v.kind) {
    case 'iva_mensual': return `IVA (104)${mesCorto(v.periodo)}`;
    case 'retenciones': return `Retenciones (103)${mesCorto(v.periodo)}`;
    case 'ats_mensual': return `ATS${mesCorto(v.periodo)}`;
    case 'iva_semestral': return 'IVA semestral';
    case 'retenciones_semestral': return 'Retenciones semestral';
    case 'ats_semestral': return 'ATS semestral';
    case 'rdep': return 'RDEP';
    case 'anticipo_utilidades': return 'Anticipo utilidades';
    case 'agp': return 'AGP';
    case 'rebefics': return 'REBEFICS';
    case 'adi': return 'ADI';
    case 'patrimonial': return 'Patrimonial';
    case 'opr_ipt': return 'OPR/IPT';
    case 'ict': return 'ICT';
    case 'isd_anual': return 'ISD anual';
    case 'proyeccion_gastos': return 'Proyección gastos';
    default: return 'Impuesto a la renta';
  }
}
