import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminDb, adminAuth } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requireActiveSession } from '@/lib/session-guard';
import { applyCostCentersAdmin } from '@/lib/cost-centers-admin';

// Internal accounting error for clear logging
function throwAccountingError(code: string, message: string, details?: object): never {
  console.error(`Accounting Error ${code}: ${message}`, details);
  const error = new Error(`Error Contable: ${message}`);
  (error as any).code = code;
  (error as any).details = details;
  throw error;
}

// Validation function based on hard rules
function validateEntry(lines: any[]) {
  let debe = 0;
  let haber = 0;

  if (lines.length === 0) {
    throwAccountingError("ACC-003", "El asiento no tiene partidas.");
  }

  for (const line of lines) {
    if (line.debe < 0 || line.haber < 0) {
      throwAccountingError("ACC-002", "No se permiten montos negativos.");
    }
    debe += line.debe;
    haber += line.haber;
  }

  // Use a tolerance for floating point comparisons
  if (Math.abs(debe - haber) > 0.001) {
    throwAccountingError("ACC-001", "El asiento está descuadrado.", {
      debe,
      haber,
    });
  }
}

async function requireMembership(companyId: string, uid: string) {
  const membershipRef = adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid);
  const membershipSnap = await membershipRef.get();
  return membershipSnap.exists;
}

async function validateAccounts(companyId: string, lines: any[]) {
  const accountIds = Array.from(
    new Set(lines.map((line) => String(line.accountId || '').trim()).filter(Boolean))
  );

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
    const accountId = String(line.accountId || '').trim();
    const account = accountsMap.get(accountId);

    if (!account) {
      throwAccountingError('ACC-005', `La cuenta ${accountId} no existe en el plan de cuentas.`);
    }

    const validatedAccount = account;

    if (validatedAccount.isActive === false) {
      throwAccountingError('ACC-006', `La cuenta ${validatedAccount.code} está inactiva.`);
    }

    if (validatedAccount.acceptsEntries === false) {
      throwAccountingError(
        'ACC-007',
        `La cuenta ${validatedAccount.code} es de grupo y no acepta movimientos contables.`
      );
    }
  }
}

async function validateFiscalRules(companyId: string, entryDate: string, lines: any[]) {
  const periodId = entryDate.slice(0, 7);
  const periodRef = adminDb.collection('companies').doc(companyId).collection('closed_periods').doc(periodId);

  const periodSnap = await periodRef.get();
  if (periodSnap.exists) {
    throwAccountingError('FIS-001', `El periodo ${periodId} esta cerrado y no se pueden registrar nuevas transacciones.`);
  }

  const ventaLine = lines.find(l => l.accountName === 'Ventas' && l.haber > 0);
  const ivaLine = lines.find(l => l.accountName === 'IVA por Pagar' && l.haber > 0);

  if (ventaLine && ivaLine) {
    const expectedIva = ventaLine.haber * 0.15;
    if (Math.abs(ivaLine.haber - expectedIva) > 0.01) {
      throwAccountingError('FIS-002', 'El IVA (15%) calculado no coincide con el valor registrado en el asiento.', {
        base: ventaLine.haber,
        registrado: ivaLine.haber,
        esperado: expectedIva,
      });
    }
  }
}

export async function POST(request: NextRequest) {
  try {
    // 1. VERIFICAR AUTENTICACIÓN
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decodedToken.uid);
    const userId = decodedToken.uid;

    // 2. OBTENER DATOS
    const { companyId, date, description, reference, lines } = await request.json();

    if (!companyId || !date || !description || !lines) {
      return NextResponse.json(
        { error: 'Faltan datos requeridos para el asiento.' },
        { status: 400 }
      );
    }

    const hasMembership = await requireMembership(companyId, userId);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa.' }, { status: 403 });
    }

    // 3. VALIDACIONES
    validateEntry(lines);
    await validateAccounts(companyId, lines);
    await validateFiscalRules(companyId, date, lines);
    const linesWithCenters = await applyCostCentersAdmin(companyId, lines as Array<{ accountId: string; accountCode: string; accountName: string; debe: number; haber: number; centroCostoId?: string }>);

    // 4. CREAR ASIENTO
    const entryRef = adminDb
      .collection("companies")
      .doc(companyId)
      .collection("journal_entries")
      .doc();

    let totalDebe = 0;
    let totalHaber = 0;
    lines.forEach((l: { debe: number; haber: number }) => {
      totalDebe += l.debe;
      totalHaber += l.haber;
    });

    await adminDb.runTransaction(async (tx) => {
      tx.set(entryRef, {
        companyId,
        date,
        description,
        status: "POSTED",
        reference,
        totals: {
          debe: totalDebe,
          haber: totalHaber,
        },
        createdBy: userId,
        createdAt: FieldValue.serverTimestamp(),
      });

      for (const line of linesWithCenters) {
        const lineRef = adminDb
          .collection("companies")
          .doc(companyId)
          .collection("journal_lines")
          .doc();
        tx.set(lineRef, {
          entryId: entryRef.id,
          accountId: line.accountId,
          accountCode: line.accountCode,
          accountName: line.accountName,
          debe: line.debe,
          haber: line.haber,
          ...(line.centroCostoId ? { centroCostoId: line.centroCostoId } : {}),
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({ success: true, entryId: entryRef.id });

  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error("ERROR:", error);
    
    if (error.code) {
      return NextResponse.json(
        { error: error.message, code: error.code, details: error.details },
        { status: 400 }
      );
    }
    
    return NextResponse.json(
      { error: safeErrorMessage(error, 'Error al crear el asiento contable') },
      { status: 500 }
    );
  }
}
