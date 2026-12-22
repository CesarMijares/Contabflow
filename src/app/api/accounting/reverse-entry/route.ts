import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminAuth } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requireActiveSession } from '@/lib/session-guard';
import { requireCompanyRole } from '@/lib/api-access';

function throwAccountingError(code: string, message: string, details?: object) {
  console.error(`Accounting Error ${code}: ${message}`, details);
  const error = new Error(`Error Contable: ${message}`);
  (error as any).code = code;
  (error as any).details = details;
  throw error;
}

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

  if (Math.abs(debe - haber) > 0.001) {
    throwAccountingError("ACC-001", "El asiento está descuadrado.", {
      debe,
      haber,
    });
  }
}

async function validateFiscalRules(companyId: string, entryDate: string) {
  const periodId = entryDate.slice(0, 7);
  const periodRef = adminDb.collection('companies').doc(companyId).collection('closed_periods').doc(periodId);

  const periodSnap = await periodRef.get();
  if (periodSnap.exists) {
    throwAccountingError('FIS-001', `El periodo ${periodId} esta cerrado y no se pueden registrar nuevas transacciones.`);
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
    const { companyId, entryId } = await request.json();

    if (!companyId || !entryId) {
      return NextResponse.json(
        { error: 'Faltan companyId o entryId.' },
        { status: 400 }
      );
    }

    // Aislamiento de tenant: solo miembros de la empresa con rol contable pueden revertir.
    try {
      await requireCompanyRole(
        String(companyId),
        userId,
        ['owner', 'admin', 'accountant', 'contador'],
        'Tu rol no permite revertir asientos.'
      );
    } catch (accessError) {
      return NextResponse.json({ error: (accessError as Error).message }, { status: 403 });
    }

    const reversalDate = hoyEcuador();

    // 3. VALIDAR ASIENTO ORIGINAL
    const entryRef = adminDb
      .collection("companies")
      .doc(companyId)
      .collection("journal_entries")
      .doc(entryId);
    
    const entrySnap = await entryRef.get();

    if (!entrySnap.exists) {
      return NextResponse.json(
        { error: 'El asiento no existe.' },
        { status: 404 }
      );
    }

    const entryData = entrySnap.data();
    if (entryData?.status !== "POSTED") {
      return NextResponse.json(
        { error: "Solo se pueden revertir asientos en estado 'POSTED'." },
        { status: 400 }
      );
    }

    if (entryData?.reference?.module === 'cierre') {
      return NextResponse.json(
        { error: 'El cierre del ejercicio se revierte desde Periodos, con la misma fecha del cierre.' },
        { status: 400 }
      );
    }
    if (entryData?.reference?.module === 'conciliacion-tributaria') {
      return NextResponse.json(
        { error: 'La provisión de participación e impuesto a la renta se revierte desde Conciliación tributaria.' },
        { status: 400 }
      );
    }
    if (entryData?.reference?.module === 'f103-pago') {
      return NextResponse.json({ error: 'El pago del formulario 103 se anula desde Impuestos → Declaraciones y calendario.' }, { status: 400 });
    }
    if (entryData?.reference?.module === 'nomina' || entryData?.reference?.module === 'nomina-pago') {
      return NextResponse.json(
        { error: 'Los asientos de nómina se revierten desde Nómina (anular la aprobación del rol).' },
        { status: 400 }
      );
    }
    if (entryData?.reference?.module === 'kardex') {
      return NextResponse.json(
        { error: 'Los asientos del Kardex (costo de ventas y ajustes de inventario) no se revierten a mano: registra un ajuste de inventario.' },
        { status: 400 }
      );
    }
    if (entryData?.reference?.module === 'reversal') {
      return NextResponse.json(
        { error: "No se puede revertir un asiento de reversión." },
        { status: 400 }
      );
    }

    // 4. VALIDAR PERÍODO FISCAL
    await validateFiscalRules(companyId, reversalDate);

    // 5. OBTENER LÍNEAS ORIGINALES
    const linesSnap = await adminDb
      .collection("companies")
      .doc(companyId)
      .collection("journal_lines")
      .where("entryId", "==", entryId)
      .get();

    const reversedLines: any[] = [];
    linesSnap.forEach((doc) => {
      const l = doc.data();
      reversedLines.push({
        accountId: l.accountId,
        accountCode: l.accountCode,
        accountName: l.accountName,
        debe: l.haber, // Swap debe and haber
        haber: l.debe,
        // Mismo centro de costo que el original, para que el reporte por centro quede en cero.
        ...(l.centroCostoId ? { centroCostoId: String(l.centroCostoId) } : {}),
      });
    });

    // 6. MARCAR ORIGINAL COMO REVERTIDO
    await entryRef.update({ status: "REVERSED" });

    // 7. CREAR NUEVO ASIENTO DE REVERSIÓN
    validateEntry(reversedLines);

    const newEntryRef = adminDb
      .collection("companies")
      .doc(companyId)
      .collection("journal_entries")
      .doc();

    let totalDebe = 0;
    let totalHaber = 0;
    reversedLines.forEach((l) => {
      totalDebe += l.debe;
      totalHaber += l.haber;
    });

    await adminDb.runTransaction(async (tx) => {
      tx.set(newEntryRef, {
        companyId,
        date: reversalDate,
        description: `Reverso del asiento ${entryId}`,
        status: "POSTED",
        reference: { module: "reversal", operationId: entryId },
        totals: {
          debe: totalDebe,
          haber: totalHaber,
        },
        createdBy: userId,
        createdAt: FieldValue.serverTimestamp(),
      });

      for (const line of reversedLines) {
        const lineRef = adminDb
          .collection("companies")
          .doc(companyId)
          .collection("journal_lines")
          .doc();
        tx.set(lineRef, {
          entryId: newEntryRef.id,
          ...line,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({ success: true, newEntryId: newEntryRef.id });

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
      { error: safeErrorMessage(error, 'Error al revertir el asiento') },
      { status: 500 }
      );
  }
}
