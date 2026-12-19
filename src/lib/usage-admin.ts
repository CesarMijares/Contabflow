import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { BILLING_PLANS } from '@/lib/billing';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import {
  EVENT_MILESTONE,
  addDays,
  buildUsageReport,
  retentionCutoff,
  windowDays,
  type CompanyUsage,
  type MilestoneKey,
  type Segment,
  type UsageEvent,
} from '@/lib/usage';

/**
 * Registro y lectura de la analítica de uso (ítem 58). Ver src/lib/usage.ts.
 *
 * usage_daily/{companyId}_{AAAA-MM-DD}: { companyId, day, counts: {evento: n}, activeUsers: [uid] }
 * usage_companies/{companyId}: { companyId, milestones: {hito: Timestamp}, lastActiveAt, origin? }
 *
 * Registrar nunca debe romper la acción del usuario: todo error se traga y se informa en consola.
 */

const DAILY = 'usage_daily';
const COMPANIES = 'usage_companies';

// Caché por instancia: evita escribir varias veces lo mismo en el mismo día.
const activityCache = new Map<string, string>();
const milestoneCache = new Set<string>();

export function resetUsageCachesForTests() {
  activityCache.clear();
  milestoneCache.clear();
}

const dailyRef = (companyId: string, day: string) => adminDb.collection(DAILY).doc(`${companyId}_${day}`);

/** Registra una acción de la empresa. Marca el hito la primera vez. Nunca lanza. */
export async function recordUsage(companyId: string, event: UsageEvent, at: Date = new Date()) {
  if (!companyId) return;
  try {
    const day = hoyEcuador(at);
    await dailyRef(companyId, day).set(
      { companyId, day, counts: { [event]: FieldValue.increment(1) }, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    const hito = EVENT_MILESTONE[event];
    if (!hito) return;
    const key = `${companyId}|${hito}`;
    if (milestoneCache.has(key)) return;
    const ref = adminDb.collection(COMPANIES).doc(companyId);
    await adminDb.runTransaction(async (tx) => {
      const actual = (await tx.get(ref)).data() ?? {};
      if (actual.milestones?.[hito]) return;
      tx.set(ref, { companyId, milestones: { [hito]: Timestamp.fromDate(at) } }, { merge: true });
    });
    milestoneCache.add(key);
  } catch (error) {
    console.error('No se pudo registrar el uso', event, (error as Error).message);
  }
}

/** Marca que alguien de la empresa entró hoy. Una escritura por persona y por día. Nunca lanza. */
export async function touchActivity(companyId: string, uid: string, at: Date = new Date()) {
  if (!companyId || !uid) return;
  const day = hoyEcuador(at);
  const key = `${companyId}|${uid}`;
  if (activityCache.get(key) === day) return;
  try {
    const batch = adminDb.batch();
    batch.set(dailyRef(companyId, day), { companyId, day, activeUsers: FieldValue.arrayUnion(uid) }, { merge: true });
    batch.set(adminDb.collection(COMPANIES).doc(companyId), { companyId, lastActiveAt: Timestamp.fromDate(at) }, { merge: true });
    await batch.commit();
    activityCache.set(key, day);
  } catch (error) {
    console.error('No se pudo registrar la actividad', (error as Error).message);
  }
}

function toDay(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) return hoyEcuador(value.toDate());
  if (value instanceof Date) return hoyEcuador(value);
  if (typeof (value as any)?.toDate === 'function') return hoyEcuador((value as any).toDate());
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return hoyEcuador(new Date(value));
  return null;
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof (value as any)?.toMillis === 'function') return (value as any).toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') return Date.parse(value) || 0;
  return 0;
}

/** Borra la analítica de una empresa (borrado de cuentas canceladas, ítem 63). */
export async function deleteCompanyUsage(companyId: string) {
  for (;;) {
    const snap = await adminDb.collection(DAILY).where('companyId', '==', companyId).limit(400).get();
    if (snap.empty) break;
    const batch = adminDb.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (snap.size < 400) break;
  }
  await adminDb.collection(COMPANIES).doc(companyId).delete();
}

/** Borra los registros diarios de hace más de 13 meses. Acotado por llamada; lo llama el cron. */
export async function purgeOldUsage(now: Date = new Date(), max = 400) {
  const cutoff = retentionCutoff(hoyEcuador(now));
  const snap = await adminDb.collection(DAILY).where('day', '<', cutoff).limit(max).get();
  if (snap.empty) return 0;
  const batch = adminDb.batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return snap.size;
}
