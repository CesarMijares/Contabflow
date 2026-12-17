import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { del, list } from '@vercel/blob';
import { adminAuth, adminDb } from './firebase-admin';
import { companyBlobPrefixes, deletionStatus, memberPlan } from './cuentas';
import { deleteCompanyUsage } from './uso-data';

/**
 * Ejecuta el borrado de una cuenta cancelada (ítem 63), migrado de
 * src/lib/account-deletion-admin.ts de la raíz al retirar
 * /admin/cuentas-canceladas de la app de clientes (PR #83). Lo confirma un
 * rol interno con cuentas:manage; aquí se vuelve a comprobar que la cuenta
 * cumple el plazo.
 *
 * Se borra: la empresa con todas sus subcolecciones, sus archivos de Blob, sus tickets de
 * soporte y el acceso de los usuarios que no pertenecen a otra empresa.
 * Se conserva: lo que ContabFlow debe guardar por ley como proveedor (pagos y facturas de la
 * suscripción, en billing_* y en la empresa emisora), y un registro mínimo del borrado sin datos
 * personales (account_deletions).
 *
 * Requiere en contabflow-admin las mismas variables que usaba la app
 * principal: BLOB_READ_WRITE_TOKEN (archivos) y PLATFORM_BILLING_COMPANY_ID
 * (empresa emisora que nunca se borra). Sin token de Blob el borrado se
 * niega antes de tocar nada: nunca se borra la empresa dejando archivos.
 */

const platformCompanyId = () => String(process.env.PLATFORM_BILLING_COMPANY_ID || '').trim();

export class DeletionError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function requireBlobToken() {
  if (!String(process.env.BLOB_READ_WRITE_TOKEN || '').trim()) {
    throw new DeletionError(
      'Falta BLOB_READ_WRITE_TOKEN en contabflow-admin: sin acceso a los archivos no se borra nada.',
      503,
    );
  }
}

export async function listDeletionCandidates(today?: string) {
  const snap = await adminDb().collection('companies').where('cancelacion.estado', '==', 'solicitada').get();
  return snap.docs
    .map((d) => {
      const company = d.data();
      const status = deletionStatus(company, { today, companyId: d.id, platformCompanyId: platformCompanyId() });
      return {
        companyId: d.id,
        nombre: String(company.name || company.razonSocial || company.nombre || ''),
        ruc: String(company.ruc || ''),
        solicitadaAt: company.cancelacion?.solicitadaAt?.toDate?.()?.toISOString?.() ?? null,
        status,
      };
    })
    .sort((a, b) => String(a.status.exportUntil ?? '').localeCompare(String(b.status.exportUntil ?? '')));
}

export async function listRecentDeletions() {
  const snap = await adminDb().collection('account_deletions').orderBy('deletedAt', 'desc').limit(20).get();
  return snap.docs.map((d) => {
    const r = d.data();
    return {
      companyId: String(r.companyId || d.id),
      deletedAt: r.deletedAt?.toDate?.()?.toISOString?.() ?? null,
      docs: Number(r.docs || 0),
      blobs: Number(r.blobs || 0),
      usersDeleted: Number(r.usersDeleted || 0),
    };
  });
}

async function countCompanyDocs(companyRef: FirebaseFirestore.DocumentReference) {
  const collections = await companyRef.listCollections();
  const counts: Record<string, number> = {};
  for (const col of collections) counts[col.id] = (await col.get()).size;
  return counts;
}

async function listCompanyBlobs(companyId: string) {
  const out: string[] = [];
  for (const prefix of companyBlobPrefixes(companyId)) {
    let cursor: string | undefined;
    do {
      const page: any = await list({ prefix, cursor, limit: 1000 } as any);
      // Se filtra también aquí: nunca se borra algo fuera del prefijo de esta empresa.
      out.push(...(page.blobs ?? []).map((b: any) => String(b.pathname)).filter((p: string) => p.startsWith(prefix)));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return [...new Set(out)];
}

/** Vista previa: qué se borraría, sin tocar nada. */
export async function previewDeletion(companyId: string) {
  const db = adminDb();
  const companyRef = db.collection('companies').doc(companyId);
  const snap = await companyRef.get();
  if (!snap.exists) return null;
  const [docs, members, tickets] = await Promise.all([
    countCompanyDocs(companyRef),
    companyRef.collection('users').get(),
    db.collection('support_tickets').where('companyId', '==', companyId).get(),
  ]);
  // Sin token de Blob la vista previa sigue, pero avisa que no pudo contar archivos.
  let blobs: number | null = null;
  let blobsError = '';
  try {
    requireBlobToken();
    blobs = (await listCompanyBlobs(companyId)).length;
  } catch (e: any) {
    blobsError = String(e?.message || 'No se pudieron listar los archivos.');
  }
  const profiles = await Promise.all(members.docs.map((m) => db.collection('users').doc(m.id).get()));
  const plans = profiles.map((p) => memberPlan(companyId, p.data()));
  return {
    status: deletionStatus(snap.data() ?? {}, { companyId, platformCompanyId: platformCompanyId() }),
    docs,
    totalDocs: Object.values(docs).reduce((s, n) => s + n, 0),
    blobs,
    blobsError,
    supportTickets: tickets.size,
    usersToDelete: plans.filter((p) => p.action === 'delete').length,
    usersToKeep: plans.filter((p) => p.action === 'keep').length,
  };
}

export async function deleteCancelledCompany(companyId: string, adminUid: string) {
  requireBlobToken();
  const db = adminDb();
  const companyRef = db.collection('companies').doc(companyId);
  const snap = await companyRef.get();
  if (!snap.exists) throw new DeletionError('La empresa no existe o ya fue borrada.', 404);
  const status = deletionStatus(snap.data() ?? {}, { companyId, platformCompanyId: platformCompanyId() });
  if (!status.eligible) throw new DeletionError(`No se puede borrar: ${status.reason}`, 409);

  const preview = await previewDeletion(companyId);
  const members = (await companyRef.collection('users').get()).docs.map((d) => d.id);

  // 1. Archivos de Blob (antes que Firestore: si algo falla, la empresa sigue y se puede reintentar).
  const blobs = await listCompanyBlobs(companyId);
  for (let i = 0; i < blobs.length; i += 100) await del(blobs.slice(i, i + 100));

  // 2. Tickets de soporte de la empresa y sus eventos.
  const tickets = await db.collection('support_tickets').where('companyId', '==', companyId).get();
  for (const t of tickets.docs) {
    const events = await db.collection('support_ticket_events').where('ticketId', '==', t.id).get();
    for (const e of events.docs) await e.ref.delete();
    await db.recursiveDelete(t.ref);
  }

  // 3. La empresa con todas sus subcolecciones, y su analítica de uso (ítem 58).
  await db.recursiveDelete(companyRef);
  await deleteCompanyUsage(companyId);

  // 4. Usuarios: se borra el acceso de quien no pertenece a otra empresa.
  let usersDeleted = 0;
  let usersKept = 0;
  for (const uid of members) {
    const profileRef = db.collection('users').doc(uid);
    const plan = memberPlan(companyId, (await profileRef.get()).data());
    if (plan.action === 'delete') {
      await adminAuth().deleteUser(uid).catch((error: any) => {
        if (error?.code !== 'auth/user-not-found') throw error;
      });
      await db.recursiveDelete(profileRef);
      usersDeleted += 1;
    } else {
      await profileRef.set({ companyIds: plan.companyIds, activeCompanyId: plan.activeCompanyId }, { merge: true });
      usersKept += 1;
    }
  }

  // 5. Registro mínimo del borrado, sin nombres, RUC ni correos.
  const record = {
    companyId,
    deletedAt: FieldValue.serverTimestamp(),
    deletedBy: adminUid,
    expiresOn: status.expiresOn,
    exportUntil: status.exportUntil,
    deleteBy: status.deleteBy,
    docs: preview?.totalDocs ?? 0,
    blobs: blobs.length,
    supportTickets: tickets.size,
    usersDeleted,
    usersKept,
  };
  await db.collection('account_deletions').doc(companyId).set(record);
  return { ...record, deletedAt: new Date().toISOString() };
}
