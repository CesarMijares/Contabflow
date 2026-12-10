import { NextRequest } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

export type AccountingLineInput = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle?: string;
  centroCostoId?: string;
};

export type AccountingPayload = {
  companyId: string;
  date: string;
  description: string;
  reference?: {
    module?: string;
    operationId?: string;
  };
  lines: AccountingLineInput[];
};

export function throwAccountingError(
  code: string,
  message: string,
  details?: object
): never {
  const error = new Error(`Error Contable: ${message}`);
  (error as Error & { code?: string; details?: object }).code = code;
  if (code === 'AUTH-001') (error as Error & { status?: number }).status = 401;
  if (code === 'AUTH-002') (error as Error & { status?: number }).status = 403;
  (error as Error & { code?: string; details?: object }).details = details;
  throw error;
}

export async function getAuthContext(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throwAccountingError('AUTH-001', 'No autorizado.');
  }

  const token = authHeader.split('Bearer ')[1];
  const decodedToken = await adminAuth.verifyIdToken(token);
  return { uid: decodedToken.uid };
}

export async function requireMembership(companyId: string, uid: string) {
  const membershipRef = adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid);
  const membershipSnap = await membershipRef.get();

  if (!membershipSnap.exists) {
    throwAccountingError('AUTH-002', 'No tienes acceso a esta empresa.');
  }

  return membershipSnap.data();
}

export function normalizeLines(lines: AccountingLineInput[]) {
  return (Array.isArray(lines) ? lines : []).map((line) => ({
    accountId: String(line.accountId || '').trim(),
    accountCode: String(line.accountCode || '').trim(),
    accountName: String(line.accountName || '').trim(),
    debe: Number(line.debe || 0),
    haber: Number(line.haber || 0),
    detalle: String(line.detalle || '').trim(),
    centroCostoId: String(line.centroCostoId || '').trim(),
  }));
}

export function calculateDraftMetadata(lines: AccountingLineInput[]) {
  const normalizedLines = normalizeLines(lines);
  const nonEmptyLines = normalizedLines.filter(
    (line) =>
      line.accountId ||
      line.accountCode ||
      line.accountName ||
      line.debe > 0 ||
      line.haber > 0 ||
      line.detalle
  );

  const totalDebe = nonEmptyLines.reduce((sum, line) => sum + line.debe, 0);
  const totalHaber = nonEmptyLines.reduce((sum, line) => sum + line.haber, 0);
  const validationErrors: string[] = [];

  if (nonEmptyLines.length < 2) {
    validationErrors.push('El borrador debe tener al menos dos partidas.');
  }

  nonEmptyLines.forEach((line, index) => {
    if (!line.accountId) {
      validationErrors.push(`La línea ${index + 1} no tiene cuenta contable.`);
    }
    if (line.debe < 0 || line.haber < 0) {
      validationErrors.push(`La línea ${index + 1} tiene montos negativos.`);
    }
    if (line.debe === 0 && line.haber === 0) {
      validationErrors.push(`La línea ${index + 1} no tiene valor en debe o haber.`);
    }
  });

  if (Math.abs(totalDebe - totalHaber) > 0.001) {
    validationErrors.push('El asiento está descuadrado.');
  }

  return {
    lines: nonEmptyLines,
    totals: {
      debe: totalDebe,
      haber: totalHaber,
    },
    lineCount: nonEmptyLines.length,
    isBalanced: Math.abs(totalDebe - totalHaber) <= 0.001 && totalDebe > 0,
    validationErrors,
  };
}

export async function validateAccounts(companyId: string, lines: AccountingLineInput[]) {
  const accountIds = Array.from(new Set(lines.map((line) => line.accountId).filter(Boolean)));

  if (accountIds.length === 0) {
    throwAccountingError('ACC-004', 'No se seleccionaron cuentas contables válidas.');
  }

  const accountSnaps = await Promise.all(
    accountIds.map((accountId) =>
      adminDb
        .collection('companies')
        .doc(companyId)
        .collection('chart_of_accounts')
        .doc(accountId)
        .get()
    )
  );

  const accountsMap = new Map(
    accountSnaps.filter((snap) => snap.exists).map((snap) => [snap.id, snap.data()])
  );

  for (const line of lines) {
    const account = accountsMap.get(line.accountId);

    if (!account) {
      throwAccountingError('ACC-005', `La cuenta ${line.accountId} no existe en el plan de cuentas.`);
    }

    if (account.isActive === false) {
      throwAccountingError('ACC-006', `La cuenta ${account.code} está inactiva.`);
    }

    if (account.acceptsEntries === false) {
      throwAccountingError(
        'ACC-007',
        `La cuenta ${account.code} es de grupo y no acepta movimientos contables.`
      );
    }
  }
}

export async function validateFiscalRules(
  companyId: string,
  entryDate: string,
  lines: AccountingLineInput[]
) {
  const periodId = entryDate.slice(0, 7);
  const periodRef = adminDb
    .collection('companies')
    .doc(companyId)
    .collection('closed_periods')
    .doc(periodId);

  const periodSnap = await periodRef.get();
  if (periodSnap.exists) {
    throwAccountingError(
      'FIS-001',
      `El período ${periodId} está cerrado y no se pueden registrar nuevas transacciones.`
    );
  }

  const ventaLine = lines.find((line) => line.accountName === 'Ventas' && line.haber > 0);
  const ivaLine = lines.find((line) => line.accountName === 'IVA por Pagar' && line.haber > 0);

  if (ventaLine && ivaLine) {
    const expectedIva = ventaLine.haber * 0.15;
    if (Math.abs(ivaLine.haber - expectedIva) > 0.01) {
      throwAccountingError(
        'FIS-002',
        'El IVA (15%) calculado no coincide con el valor registrado en el asiento.',
        {
          base: ventaLine.haber,
          registrado: ivaLine.haber,
          esperado: expectedIva,
        }
      );
    }
  }
}

export async function writePostedEntry(
  payload: AccountingPayload,
  uid: string,
  entryId?: string
) {
  const entryRef = entryId
    ? adminDb.collection('companies').doc(payload.companyId).collection('journal_entries').doc(entryId)
    : adminDb.collection('companies').doc(payload.companyId).collection('journal_entries').doc();

  const metadata = calculateDraftMetadata(payload.lines);

  await adminDb.runTransaction(async (tx) => {
    const linesQuery = await adminDb
      .collection('companies')
      .doc(payload.companyId)
      .collection('journal_lines')
      .where('entryId', '==', entryRef.id)
      .get();

    linesQuery.docs.forEach((lineDoc) => tx.delete(lineDoc.ref));

    tx.set(
      entryRef,
      {
        companyId: payload.companyId,
        date: payload.date,
        description: payload.description,
        status: 'POSTED',
        ref: payload.reference ?? null,
        reference: payload.reference ?? null,
        totals: metadata.totals,
        lineCount: metadata.lineCount,
        isBalanced: true,
        validationErrors: [],
        createdBy: uid,
        updatedAt: FieldValue.serverTimestamp(),
        ...(entryId ? {} : { createdAt: FieldValue.serverTimestamp() }),
      },
      { merge: true }
    );

    metadata.lines.forEach((line) => {
      const lineRef = adminDb
        .collection('companies')
        .doc(payload.companyId)
        .collection('journal_lines')
        .doc();

      tx.set(lineRef, {
        entryId: entryRef.id,
        accountId: line.accountId,
        accountCode: line.accountCode,
        accountName: line.accountName,
        detalle: line.detalle,
        debe: line.debe,
        haber: line.haber,
        ...(line.centroCostoId ? { centroCostoId: line.centroCostoId } : {}),
        createdAt: FieldValue.serverTimestamp(),
      });
    });
  });

  return {
    entryId: entryRef.id,
    metadata,
  };
}
