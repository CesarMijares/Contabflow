import * as admin from "firebase-admin";
import * as functions from "firebase-functions";

const db = admin.firestore();
const EXPIRED_STATUS = "expired";
const ACTIVE_STATUSES = ["active", "trialing"];
const REMINDER_DAYS = [7, 3, 1];

type NotificationSeverity = "info" | "warning" | "critical";

function timestampToMillis(value: FirebaseFirestore.Timestamp | Date | string | number | undefined) {
  if (!value) return null;
  if (value instanceof admin.firestore.Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
  }
  return null;
}

async function updateGlobalUsersForCompany(
  companyId: string,
  companyData: FirebaseFirestore.DocumentData,
  now: FirebaseFirestore.Timestamp
) {
  const usersSnap = await db
    .collection("users")
    .where("activeCompanyId", "==", companyId)
    .get();

  const batches: FirebaseFirestore.WriteBatch[] = [];
  let batch = db.batch();
  let writes = 0;

  usersSnap.docs.forEach((userDoc) => {
    batch.update(userDoc.ref, {
      plan: companyData.plan ?? "trial",
      subscriptionStatus: EXPIRED_STATUS,
      planActivatedAt: companyData.planActivatedAt ?? null,
      planExpiresAt: companyData.planExpiresAt ?? null,
      planDurationDays: companyData.planDurationDays ?? null,
      updatedAt: now,
    });
    writes += 1;

    if (writes === 450) {
      batches.push(batch);
      batch = db.batch();
      writes = 0;
    }
  });

  if (writes > 0) {
    batches.push(batch);
  }

  await Promise.all(batches.map((item) => item.commit()));
}

async function expireCompany(
  companyDoc: FirebaseFirestore.QueryDocumentSnapshot,
  now: FirebaseFirestore.Timestamp
) {
  const companyData = companyDoc.data();
  const currentStatus = String(companyData.subscriptionStatus ?? "").toLowerCase();

  if (!ACTIVE_STATUSES.includes(currentStatus)) {
    return false;
  }

  const expiresAt = timestampToMillis(companyData.planExpiresAt);
  if (!expiresAt || expiresAt > now.toMillis()) {
    return false;
  }

  await companyDoc.ref.update({
    subscriptionStatus: EXPIRED_STATUS,
    expiredAt: now,
    updatedAt: now,
  });

  await updateGlobalUsersForCompany(companyDoc.id, companyData, now);

  await db.collection("billing_audit_log").add({
    action: "PLAN_EXPIRED",
    source: "scheduled_function",
    companyId: companyDoc.id,
    companyName: companyData.name ?? null,
    ownerId: companyData.ownerId ?? null,
    plan: companyData.plan ?? "trial",
    previousSubscriptionStatus: companyData.subscriptionStatus ?? null,
    subscriptionStatus: EXPIRED_STATUS,
    planActivatedAt: companyData.planActivatedAt ?? null,
    planExpiresAt: companyData.planExpiresAt ?? null,
    createdAt: now,
  });

  await createCompanyNotification(
    companyDoc,
    {
      type: "PLAN_EXPIRED",
      title: "Plan vencido",
      description: "Tu plan vencio. Renueva para mantener el acceso completo.",
      href: "/pricing",
      severity: "critical",
    },
    now
  );

  return true;
}

function getRemainingDays(expiresAtMillis: number, nowMillis: number) {
  const diff = expiresAtMillis - nowMillis;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

async function createCompanyNotification(
  companyDoc: FirebaseFirestore.QueryDocumentSnapshot,
  data: {
    type: string;
    title: string;
    description: string;
    href: string;
    severity: NotificationSeverity;
    remainingDays?: number;
  },
  now: FirebaseFirestore.Timestamp
) {
  await companyDoc.ref.collection("notifications").add({
    ...data,
    source: "billing",
    isActive: true,
    readBy: [],
    createdAt: now,
  });
}

async function createExpirationReminder(
  companyDoc: FirebaseFirestore.QueryDocumentSnapshot,
  remainingDays: number,
  now: FirebaseFirestore.Timestamp
) {
  const companyData = companyDoc.data();
  const currentStatus = String(companyData.subscriptionStatus ?? "").toLowerCase();

  if (!ACTIVE_STATUSES.includes(currentStatus)) {
    return false;
  }

  const notifiedDays = Array.isArray(companyData.planReminderNotifiedDays)
    ? companyData.planReminderNotifiedDays.map((item) => Number(item))
    : [];

  if (notifiedDays.includes(remainingDays)) {
    return false;
  }

  await companyDoc.ref.update({
    planReminderNotifiedDays: admin.firestore.FieldValue.arrayUnion(remainingDays),
    lastPlanReminderAt: now,
    updatedAt: now,
  });

  await db.collection("billing_audit_log").add({
    action: "PLAN_EXPIRATION_REMINDER",
    source: "scheduled_function",
    companyId: companyDoc.id,
    companyName: companyData.name ?? null,
    ownerId: companyData.ownerId ?? null,
    plan: companyData.plan ?? "trial",
    subscriptionStatus: companyData.subscriptionStatus ?? null,
    remainingDays,
    planActivatedAt: companyData.planActivatedAt ?? null,
    planExpiresAt: companyData.planExpiresAt ?? null,
    createdAt: now,
  });

  await createCompanyNotification(
    companyDoc,
    {
      type: "PLAN_EXPIRATION_REMINDER",
      title: "Tu plan esta por vencer",
      description:
        remainingDays === 1
          ? "Tu plan vence manana. Renueva para evitar interrupciones."
          : `Tu plan vence en ${remainingDays} dias. Renueva con tiempo para evitar interrupciones.`,
      href: "/pricing",
      severity: remainingDays === 1 ? "critical" : "warning",
      remainingDays,
    },
    now
  );

  return true;
}

export const expirePlansDaily = functions
  .region("us-central1")
  .pubsub.schedule("every day 03:00")
  .timeZone("America/Guayaquil")
  .onRun(async () => {
    const now = admin.firestore.Timestamp.now();
    const companiesSnap = await db
      .collection("companies")
      .where("planExpiresAt", "<=", now)
      .get();

    let expiredCount = 0;

    for (const companyDoc of companiesSnap.docs) {
      const expired = await expireCompany(companyDoc, now);
      if (expired) expiredCount += 1;
    }

    functions.logger.info("Plan expiration job completed", {
      scanned: companiesSnap.size,
      expired: expiredCount,
    });

    return null;
  });

export const planExpirationRemindersDaily = functions
  .region("us-central1")
  .pubsub.schedule("every day 02:30")
  .timeZone("America/Guayaquil")
  .onRun(async () => {
    const now = admin.firestore.Timestamp.now();
    const maxReminderDate = admin.firestore.Timestamp.fromMillis(
      now.toMillis() + 7 * 24 * 60 * 60 * 1000
    );

    const companiesSnap = await db
      .collection("companies")
      .where("planExpiresAt", ">", now)
      .where("planExpiresAt", "<=", maxReminderDate)
      .get();

    let reminderCount = 0;

    for (const companyDoc of companiesSnap.docs) {
      const expiresAt = timestampToMillis(companyDoc.data().planExpiresAt);
      if (!expiresAt) continue;

      const remainingDays = getRemainingDays(expiresAt, now.toMillis());
      if (!REMINDER_DAYS.includes(remainingDays)) continue;

      const created = await createExpirationReminder(companyDoc, remainingDays, now);
      if (created) reminderCount += 1;
    }

    functions.logger.info("Plan expiration reminder job completed", {
      scanned: companiesSnap.size,
      reminders: reminderCount,
    });

    return null;
  });
