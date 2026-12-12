/**
 * Horario de soporte y plazos en horas hábiles (ítem 55, prototipo p55 aprobado).
 *
 * Soporte atiende de lunes a viernes, de 8:30 a 17:30 hora de Ecuador (UTC-5, sin horario de
 * verano), excepto feriados nacionales. Los plazos de respuesta corren solo dentro de ese horario.
 *
 * Feriados nacionales según el calendario del Viceministerio de Turismo 2026–2030, con los
 * traslados de cada año. Revisar cada diciembre: el Ejecutivo puede mover o agregar días por decreto.
 */

export const SUPPORT_OPEN_MINUTE = 8 * 60 + 30; // 8:30
export const SUPPORT_CLOSE_MINUTE = 17 * 60 + 30; // 17:30
export const BUSINESS_DAY_MINUTES = SUPPORT_CLOSE_MINUTE - SUPPORT_OPEN_MINUTE; // 540
const OFFSET_MS = 5 * 3600_000; // Ecuador: UTC-5 todo el año

/** Días de descanso obligatorio (fecha en que se descansa, ya trasladada). */
export const ECUADOR_HOLIDAYS = new Set<string>([
  // 2026 (los anteriores a diciembre ya pasaron; quedan para cálculos de tickets viejos)
  '2026-01-01', '2026-01-02', '2026-02-16', '2026-02-17', '2026-04-03', '2026-05-01', '2026-05-25',
  '2026-08-10', '2026-10-09', '2026-11-02', '2026-11-03', '2026-12-25',
  // 2027
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-04-30', '2027-05-24',
  '2027-08-09', '2027-10-08', '2027-11-01', '2027-11-05', '2027-12-24',
]);

/** Último año con feriados cargados: después de él se avisa en el panel. */
export const HOLIDAYS_LOADED_UNTIL = 2027;

type Local = { day: string; minute: number; weekday: number };

function toLocal(date: Date): Local {
  const d = new Date(date.getTime() - OFFSET_MS);
  return { day: d.toISOString().slice(0, 10), minute: d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60, weekday: d.getUTCDay() };
}

function fromLocal(day: string, minute: number): Date {
  return new Date(Date.parse(`${day}T00:00:00Z`) + minute * 60_000 + OFFSET_MS);
}

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function isBusinessDay(day: string) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !ECUADOR_HOLIDAYS.has(day);
}

/** ¿Está soporte atendiendo en este momento? */
export function isWithinSupportHours(date: Date = new Date()) {
  const l = toLocal(date);
  return isBusinessDay(l.day) && l.minute >= SUPPORT_OPEN_MINUTE && l.minute < SUPPORT_CLOSE_MINUTE;
}

/** Próximo momento en que soporte atiende (el mismo instante si ya está en horario). */
export function nextSupportOpening(date: Date = new Date()): Date {
  const l = toLocal(date);
  if (isBusinessDay(l.day) && l.minute < SUPPORT_CLOSE_MINUTE) {
    return l.minute >= SUPPORT_OPEN_MINUTE ? date : fromLocal(l.day, SUPPORT_OPEN_MINUTE);
  }
  let day = nextDay(l.day);
  for (let i = 0; i < 30 && !isBusinessDay(day); i++) day = nextDay(day);
  return fromLocal(day, SUPPORT_OPEN_MINUTE);
}

/** Suma minutos hábiles a una fecha. */
export function addBusinessMinutes(start: Date, minutes: number): Date {
  let cursor = nextSupportOpening(start);
  let remaining = Math.max(0, minutes);
  for (let guard = 0; guard < 400; guard++) {
    const l = toLocal(cursor);
    const available = SUPPORT_CLOSE_MINUTE - l.minute;
    if (remaining <= available) return fromLocal(l.day, l.minute + remaining);
    remaining -= available;
    cursor = nextSupportOpening(fromLocal(l.day, SUPPORT_CLOSE_MINUTE));
  }
  return cursor;
}

/** Minutos hábiles entre dos fechas (0 si end es anterior). */
export function businessMinutesBetween(start: Date, end: Date): number {
  if (end.getTime() <= start.getTime()) return 0;
  let total = 0;
  let cursor = nextSupportOpening(start);
  for (let guard = 0; guard < 400 && cursor.getTime() < end.getTime(); guard++) {
    const l = toLocal(cursor);
    const close = fromLocal(l.day, SUPPORT_CLOSE_MINUTE);
    const until = end.getTime() < close.getTime() ? end : close;
    total += (until.getTime() - cursor.getTime()) / 60_000;
    cursor = nextSupportOpening(close);
  }
  return Math.round(total);
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «hoy 17:25», «mañana 9:30», «lunes 14 dic, 11:40» (hora de Ecuador). */
export function formatSupportTime(date: Date, now: Date = new Date()) {
  const l = toLocal(date);
  const n = toLocal(now);
  const hh = Math.floor(l.minute / 60);
  const mm = String(Math.floor(l.minute % 60)).padStart(2, '0');
  const hora = `${hh}:${mm}`;
  if (l.day === n.day) return `hoy ${hora}`;
  if (l.day === nextDay(n.day)) return `mañana ${hora}`;
  const [, m, d] = l.day.split('-').map(Number);
  return `${DIAS[l.weekday]} ${d} ${MESES[m - 1]}, ${hora}`;
}

/** «45 min», «3 h 10 min», «2 días hábiles» a partir de minutos hábiles. */
export function formatBusinessMinutes(minutes: number) {
  const m = Math.max(0, Math.round(minutes));
  if (m >= BUSINESS_DAY_MINUTES && m % BUSINESS_DAY_MINUTES === 0) {
    const d = m / BUSINESS_DAY_MINUTES;
    return `${d} ${d === 1 ? 'día hábil' : 'días hábiles'}`;
  }
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} ${h === 1 ? 'hora hábil' : 'horas hábiles'}`;
}

export const SUPPORT_HOURS_LABEL = 'Lunes a viernes, de 8:30 a 17:30 (hora de Ecuador), excepto feriados nacionales';
