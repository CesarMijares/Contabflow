/**
 * Fechas en hora de Ecuador (America/Guayaquil, UTC-5).
 * `new Date().toISOString().slice(0, 10)` da la fecha en UTC: desde las 19:00 de
 * Ecuador ya es "mañana", y el SRI rechaza el comprobante (error 65, fecha extemporánea).
 */
export const ZONA_ECUADOR = 'America/Guayaquil';

/** Fecha de hoy en Ecuador como AAAA-MM-DD. */
export function hoyEcuador(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_ECUADOR,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);
}

/** Días de diferencia entre dos fechas AAAA-MM-DD (b - a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}

/** El SRI acepta comprobantes con hasta 129.600 minutos (90 días) de antigüedad. */
export const SRI_DIAS_TOLERANCIA = 90;

/** Devuelve un mensaje si la fecha no se puede usar para emitir al SRI hoy; null si está bien. */
export function problemaFechaEmision(fecha: string, ahora: Date = new Date()): string | null {
  const dia = String(fecha || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return 'La fecha de emisión no es válida.';
  const hoy = hoyEcuador(ahora);
  const atraso = diasEntre(dia, hoy);
  if (atraso < 0) {
    return `La fecha de emisión (${dia}) es posterior a hoy en Ecuador (${hoy}). Cámbiala a ${hoy} o espera a ese día.`;
  }
  if (atraso > SRI_DIAS_TOLERANCIA) {
    return `La fecha de emisión (${dia}) tiene más de ${SRI_DIAS_TOLERANCIA} días: el SRI ya no la acepta.`;
  }
  return null;
}

/** Día (AAAA-MM-DD) en Ecuador de un instante concreto. */
export function fechaEcuador(momento: Date): string {
  return hoyEcuador(momento);
}

/**
 * Convierte a AAAA-MM-DD un valor de fecha guardado de distintas formas
 * (texto, Date, Timestamp de Firestore o { seconds }).
 *
 * - Texto: se toman los 10 primeros caracteres tal cual.
 * - Instante exactamente a medianoche UTC: es una fecha "pura" guardada como
 *   AAAA-MM-DDT00:00Z, así que se respeta su día (convertirla a Ecuador la
 *   correría al día anterior).
 * - Cualquier otro instante (por ejemplo createdAt): se usa el día en Ecuador.
 */
export function fechaDeValor(valor: unknown): string | null {
  if (!valor) return null;
  if (typeof valor === 'string') return valor.slice(0, 10) || null;
  let momento: Date | null = null;
  if (valor instanceof Date) momento = valor;
  else if (typeof (valor as { toDate?: unknown }).toDate === 'function') {
    momento = (valor as { toDate: () => Date }).toDate();
  } else if (typeof (valor as { seconds?: unknown }).seconds === 'number') {
    momento = new Date((valor as { seconds: number }).seconds * 1000);
  }
  if (!momento || Number.isNaN(momento.getTime())) return null;
  const esMedianocheUtc =
    momento.getUTCHours() === 0 &&
    momento.getUTCMinutes() === 0 &&
    momento.getUTCSeconds() === 0 &&
    momento.getUTCMilliseconds() === 0;
  return esMedianocheUtc ? momento.toISOString().slice(0, 10) : fechaEcuador(momento);
}
