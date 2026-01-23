import * as admin from "firebase-admin";
import * as functions from "firebase-functions";

const db = admin.firestore();

// Internal accounting error for clear logging
function throwAccountingError(
  code: string,
  message: string,
  details?: object
) {
  console.error(`Accounting Error ${code}: ${message}`, details);
  throw new functions.https.HttpsError(
    "failed-precondition",
    `Error Contable: ${message}`,
    { code, ...details }
  );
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

/**
 * Validates fiscal rules like closed periods and VAT consistency.
 * @param {string} companyId The company ID.
 * @param {string} entryDate The date of the journal entry in 'YYYY-MM-DD' format.
 * @param {any[]} lines The lines of the journal entry.
 */
async function validateFiscalRules(companyId: string, entryDate: string, lines: any[]) {
    // 1. Check for closed accounting period
    // The period ID is the year and month, e.g., '2026-01'
    const periodId = entryDate.slice(0, 7); 
    const periodRef = db.collection('companies').doc(companyId).collection('closed_periods').doc(periodId);
    
    try {
        const periodSnap = await periodRef.get();
        if (periodSnap.exists) {
            throwAccountingError('FIS-001', `El período ${periodId} está cerrado y no se pueden registrar nuevas transacciones.`);
        }
    } catch (e) {
        // If collection doesn't exist, it's fine. If other error, log it.
        console.warn("Could not check for closed periods. This might be expected if it's the first run.", e);
    }

    // 2. Validate VAT (IVA) for sales (assuming 15%)
    const ventaLine = lines.find(l => l.accountName === 'Ventas' && l.haber > 0);
    const ivaLine = lines.find(l => l.accountName === 'IVA por Pagar' && l.haber > 0);

    if (ventaLine && ivaLine) {
        // Current VAT rate in Ecuador is 15%
        const expectedIva = ventaLine.haber * 0.15; 
        // Use a small tolerance for floating point comparisons
        if (Math.abs(ivaLine.haber - expectedIva) > 0.01) { 
            throwAccountingError('FIS-002', 'El IVA (15%) calculado no coincide con el valor registrado en el asiento.', {
                base: ventaLine.haber,
                registrado: ivaLine.haber,
                esperado: expectedIva,
            });
        }
    }
}


// Main function to post a journal entry
export const postJournalEntry = functions.https.onCall(
  async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "El usuario no está autenticado."
      );
    }

    const { companyId, date, description, reference, lines } = data;
    const userId = context.auth.uid;

    if (!companyId || !date || !description || !lines) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Faltan datos requeridos para el asiento."
      );
    }

    // Basic accounting validation
    validateEntry(lines);
    
    // Fiscal validation layer
    await validateFiscalRules(companyId, date, lines);


    const entryRef = db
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

    try {
      await db.runTransaction(async (tx) => {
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
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        for (const line of lines) {
          const lineRef = db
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
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      });

      return { success: true, entryId: entryRef.id };
    } catch (error) {
      console.error("Transaction failed: ", error);
      throw new functions.https.HttpsError(
        "internal",
        "No se pudo completar la transacción en la base de datos."
      );
    }
  }
);

export const reverseJournalEntry = functions.https.onCall(
  async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "No auth");
    }

    const { companyId, entryId } = data;
    const userId = context.auth.uid;

    if (!companyId || !entryId) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Faltan companyId o entryId."
      );
    }
    
    const reversalDate = new Date().toISOString().split("T")[0];

    const entryRef = db
      .collection("companies")
      .doc(companyId)
      .collection("journal_entries")
      .doc(entryId);
    const entrySnap = await entryRef.get();

    if (!entrySnap.exists) {
      throw new functions.https.HttpsError("not-found", "El asiento no existe.");
    }

    const entryData = entrySnap.data();
    if (entryData?.status !== "POSTED") {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "Solo se pueden revertir asientos en estado 'POSTED'."
      );
    }

    // A reversed entry cannot be reversed again.
    if (entryData?.reference?.module === 'reversal') {
       throw new functions.https.HttpsError(
        "failed-precondition",
        "No se puede revertir un asiento de reversión."
      );
    }
    
    // Check if the period for the reversal is open
    await validateFiscalRules(companyId, reversalDate, []); // No lines to validate for VAT here

    const linesSnap = await db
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
      });
    });

    // Mark original entry as reversed
    await entryRef.update({ status: "REVERSED" });

    // Post the new reversed entry
    validateEntry(reversedLines);

    const newEntryRef = db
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

    await db.runTransaction(async (tx) => {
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
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      for (const line of reversedLines) {
        const lineRef = db
          .collection("companies")
          .doc(companyId)
          .collection("journal_lines")
          .doc();
        tx.set(lineRef, {
          entryId: newEntryRef.id,
          ...line,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    });

    return { success: true, newEntryId: newEntryRef.id };
  }
);