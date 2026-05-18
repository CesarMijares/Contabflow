import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const BACKUP_TYPE = 'contabflow-company-backup';
const SCHEMA_VERSION = 1;

const BACKUP_COLLECTIONS = [
  'chart_of_accounts',
  'journal_entries',
  'journal_lines',
  'accounting_templates',
  'accounting_recurring_entries',
  'closed_periods',
  'clientes',
  'proveedores',
  'productos',
  'product_categories',
  'compras',
  'purchase_price_history',
  'payments_payable',
  'payments_receivable',
  'facturas',
  'notasCredito',
  'notasDebito',
  'production_orders',
  'config',
  'sri_forms',
  'notifications',
] as const;

type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];

type BackupDocument = {
  id: string;
  data: Record<string, unknown>;
};

type CompanyBackup = {
  type: typeof BACKUP_TYPE;
  schemaVersion: typeof SCHEMA_VERSION;
  generatedAt: string;
  generatedBy?: string;
  company: {
    id: string;
    name?: string;
  };
  summary: Record<string, number>;
  collections: Partial<Record<BackupCollection, BackupDocument[]>>;
};

const clean = (value: unknown) => String(value ?? '').trim();

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

async function requireUser(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  return adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
}

function serializeValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;

  if (typeof (value as { toDate?: unknown }).toDate === 'function') {
    return {
      __contabflowType: 'timestamp',
      value: (value as { toDate: () => Date }).toDate().toISOString(),
    };
  }

  if (value instanceof Date) {
    return {
      __contabflowType: 'timestamp',
      value: value.toISOString(),
    };
  }

  if (Array.isArray(value)) {
    return value.map(serializeValue);
  }

  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, serializeValue(item)])
    );
  }

  return value;
}

function hydrateValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;

  if (Array.isArray(value)) {
    return value.map(hydrateValue);
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.__contabflowType === 'timestamp' && typeof record.value === 'string') {
      const date = new Date(record.value);
      if (!Number.isNaN(date.getTime())) {
        return Timestamp.fromDate(date);
      }
    }

    return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, hydrateValue(item)]));
  }

  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateBackupShape(backup: unknown): CompanyBackup {
  if (!isPlainObject(backup)) {
    throw new Error('El archivo de backup no tiene un formato valido.');
  }

  if (backup.type !== BACKUP_TYPE || backup.schemaVersion !== SCHEMA_VERSION) {
    throw new Error('El archivo no corresponde a un backup valido de ContabFlow.');
  }

  if (!isPlainObject(backup.company) || !clean(backup.company.id)) {
    throw new Error('El backup no contiene empresa valida.');
  }

  if (!isPlainObject(backup.collections)) {
    throw new Error('El backup no contiene colecciones validas.');
  }

  for (const collectionName of Object.keys(backup.collections)) {
    if (!BACKUP_COLLECTIONS.includes(collectionName as BackupCollection)) {
      throw new Error(`La coleccion ${collectionName} no esta permitida para restore controlado.`);
    }

    const documents = (backup.collections as Record<string, unknown>)[collectionName];
    if (!Array.isArray(documents)) {
      throw new Error(`La coleccion ${collectionName} tiene un formato invalido.`);
    }

    for (const doc of documents) {
      if (!isPlainObject(doc) || !clean(doc.id) || !isPlainObject(doc.data)) {
        throw new Error(`La coleccion ${collectionName} contiene documentos invalidos.`);
      }
    }
  }

  return backup as CompanyBackup;
}

function buildSummary(collections: CompanyBackup['collections']) {
  return BACKUP_COLLECTIONS.reduce<Record<string, number>>((summary, collectionName) => {
    summary[collectionName] = collections[collectionName]?.length ?? 0;
    return summary;
  }, {});
}

async function writeAudit(companyId: string, payload: Record<string, unknown>) {
  await adminDb.collection('companies').doc(companyId).collection('auditoria').add({
    companyId,
    module: 'backups',
    source: 'api',
    createdAt: FieldValue.serverTimestamp(),
    ...payload,
  });
}

async function commitInChunks(writes: Array<(batch: FirebaseFirestore.WriteBatch) => void>) {
  for (let index = 0; index < writes.length; index += 450) {
    const batch = adminDb.batch();
    writes.slice(index, index + 450).forEach((write) => write(batch));
    await batch.commit();
  }
}

export async function GET(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return jsonError('Empresa obligatoria.');
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin'], 'Tu rol no permite generar backups.');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const companySnap = await companyRef.get();
    if (!companySnap.exists) {
      return jsonError('Empresa no encontrada.', 404);
    }

    const company = companySnap.data() ?? {};
    const collections: CompanyBackup['collections'] = {};

    for (const collectionName of BACKUP_COLLECTIONS) {
      const snapshot = await companyRef.collection(collectionName).get();
      collections[collectionName] = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        data: serializeValue(docSnap.data()) as Record<string, unknown>,
      }));
    }

    const summary = buildSummary(collections);
    const backup: CompanyBackup = {
      type: BACKUP_TYPE,
      schemaVersion: SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      generatedBy: decoded.uid,
      company: {
        id: companyId,
        name: clean(company.name),
      },
      summary,
      collections,
    };

    await writeAudit(companyId, {
      action: 'BACKUP_EXPORTED',
      actorUid: decoded.uid,
      description: 'Genero backup controlado de empresa.',
      summary,
    });

    return NextResponse.json({ backup });
  } catch (error: any) {
    return jsonError(error.message || 'No se pudo generar el backup.', error.message === 'No autorizado.' ? 401 : 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await requireUser(request);
    const body = await request.json().catch(() => null);
    const companyId = clean(body?.companyId);
    const mode = clean(body?.mode);
    const confirmation = clean(body?.confirmation);

    if (!companyId) {
      return jsonError('Empresa obligatoria.');
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin'], 'Tu rol no permite restaurar backups.');

    const backup = validateBackupShape(body?.backup);
    if (backup.company.id !== companyId) {
      return jsonError('El backup pertenece a otra empresa. Restore cancelado.');
    }

    const summary = buildSummary(backup.collections);
    const totalDocs = Object.values(summary).reduce((total, count) => total + count, 0);

    if (mode === 'preview') {
      await writeAudit(companyId, {
        action: 'BACKUP_PREVIEWED',
        actorUid: decoded.uid,
        description: 'Valido un archivo de backup antes de restaurar.',
        backupGeneratedAt: backup.generatedAt,
        summary,
      });

      return NextResponse.json({
        preview: {
          company: backup.company,
          generatedAt: backup.generatedAt,
          totalDocs,
          summary,
        },
      });
    }

    if (mode !== 'restore') {
      return jsonError('Modo de restore invalido.');
    }

    if (confirmation !== 'RESTORE') {
      return jsonError('Debes confirmar el restore escribiendo RESTORE.');
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const writes: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

    for (const collectionName of BACKUP_COLLECTIONS) {
      const documents = backup.collections[collectionName] ?? [];
      for (const document of documents) {
        const data = hydrateValue(document.data) as Record<string, unknown>;
        writes.push((batch) => {
          batch.set(companyRef.collection(collectionName).doc(document.id), data, { merge: true });
        });
      }
    }

    await commitInChunks(writes);
    await writeAudit(companyId, {
      action: 'BACKUP_RESTORED',
      actorUid: decoded.uid,
      description: 'Restaura backup controlado por API segura.',
      backupGeneratedAt: backup.generatedAt,
      restoredDocs: totalDocs,
      summary,
    });

    return NextResponse.json({
      success: true,
      restoredDocs: totalDocs,
      summary,
    });
  } catch (error: any) {
    return jsonError(error.message || 'No se pudo restaurar el backup.', error.message === 'No autorizado.' ? 401 : 500);
  }
}
