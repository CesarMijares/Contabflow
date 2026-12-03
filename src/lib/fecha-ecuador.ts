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
