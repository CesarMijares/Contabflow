import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from './firebase-admin';
import {
  addDays,
  buildUsageReport,
  hoyEcuador,
  windowDays,
  type CompanyUsage,
  type MilestoneKey,
  type Segment,
} from './uso';

/**
 * Lectura de la analítica de uso para /uso, migrada de loadUsageReport de
 * src/lib/usage-admin.ts de la raíz (el registro sigue en la app principal;
 * aquí solo se lee). usage_daily/{companyId}_{AAAA-MM-DD} y
 * usage_companies/{companyId}, igual que antes.
 */

const DAILY = 'usage_daily';
const COMPANIES = 'usage_companies';

/** Duración de la prueba: BILLING_PLANS.trial.validityDays en la raíz. */
const TRIAL_DAYS = 14;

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

/** Datos del panel: empresas, sus hitos y la actividad diaria de la ventana necesaria. */
export async function loadUsageReport(periodDays: number, segment: Segment, now: Date = new Date()) {
  const db = adminDb();
  const today = hoyEcuador(now);
  const desde = addDays(today, -(windowDays(periodDays) - 1));
  const [companiesSnap, usageSnap, dailySnap] = await Promise.all([
    db.collection('companies').limit(2000).get(),
    db.collection(COMPANIES).limit(2000).get(),
    db.collection(DAILY).where('day', '>=', desde).limit(50000).get(),
  ]);

  const usage = new Map(usageSnap.docs.map((d) => [d.id, d.data()]));
  const daily = new Map<string, { activeDays: Set<string>; actionsByDay: Record<string, number> }>();
  for (const d of dailySnap.docs) {
    const r = d.data();
    const cid = String(r.companyId || '');
    if (!cid) continue;
    const entry = daily.get(cid) ?? { activeDays: new Set<string>(), actionsByDay: {} };
    const day = String(r.day);
    if (Array.isArray(r.activeUsers) && r.activeUsers.length) entry.activeDays.add(day);
    const acciones = Object.values((r.counts ?? {}) as Record<string, number>).reduce((s, n) => s + (Number(n) || 0), 0);
    if (acciones) entry.actionsByDay[day] = (entry.actionsByDay[day] ?? 0) + acciones;
    daily.set(cid, entry);
  }

  const ownerIds = [...new Set(companiesSnap.docs.map((d) => String(d.data().ownerId || '')).filter(Boolean))];
  const owners = new Map<string, string>();
  for (let i = 0; i < ownerIds.length; i += 300) {
    const refs = ownerIds.slice(i, i + 300).map((id) => db.collection('users').doc(id));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    for (const s of snaps) if (s.exists) owners.set(s.id, String(s.data()?.email || ''));
  }

  const companies: CompanyUsage[] = companiesSnap.docs.map((doc) => {
    const c = doc.data();
    const u = usage.get(doc.id) ?? {};
    const d = daily.get(doc.id);
    const createdDay = toDay(c.createdAt) ?? toDay(u.milestones?.empresa) ?? today;
    const milestones: Partial<Record<MilestoneKey, string>> = { empresa: createdDay };
    for (const [k, v] of Object.entries((u.milestones ?? {}) as Record<string, unknown>)) {
      const day = toDay(v);
      if (day) milestones[k as MilestoneKey] = day;
    }
    const plan = String(c.plan || 'trial');
    return {
      companyId: doc.id,
      nombre: String(c.name || c.legalName || c.razonSocial || 'Sin nombre'),
      plan,
      pagando: plan !== 'trial' && toMillis(c.planExpiresAt) > now.getTime(),
      createdDay,
      milestones,
      lastActiveDay: toDay(u.lastActiveAt),
      origin: u.origin ? String(u.origin) : null,
      activeDays: d ? [...d.activeDays].sort() : [],
      actionsByDay: d?.actionsByDay ?? {},
      ownerEmail: owners.get(String(c.ownerId || '')) || null,
    };
  });

  return buildUsageReport({ companies, today, periodDays, segment, trialDays: TRIAL_DAYS });
}

/** Borra la analítica de una empresa (borrado de cuentas canceladas, ítem 63). */
export async function deleteCompanyUsage(companyId: string) {
  const db = adminDb();
  for (;;) {
    const snap = await db.collection(DAILY).where('companyId', '==', companyId).limit(400).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (snap.size < 400) break;
  }
  await db.collection(COMPANIES).doc(companyId).delete();
}
