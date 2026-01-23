//contabflow/scripts/seedFirestore.js
import admin from "firebase-admin";
import fs from "fs";

admin.initializeApp({
  credential: admin.credential.cert(
    JSON.parse(fs.readFileSync("./serviceAccountKey.json", "utf8"))
  )
});

const db = admin.firestore();

async function seed() {
  const companyId = "company_demo_001";
  const userId = "user_admin_001";

  // Empresa
  await db.collection("companies").doc(companyId).set({
    name: "ContabFlow Demo",
    ruc: "0999999999001",
    plan: "pro",
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });

  // Usuarios empresa
  await db
    .collection("companies")
    .doc(companyId)
    .collection("users")
    .doc(userId)
    .set({
      role: "admin",
      email: "admin@contabflow.com",
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

  // Catálogo de cuentas
  const accounts = [
    { code: "1.1.1", name: "Caja", type: "asset" },
    { code: "1.1.2", name: "Banco", type: "asset" },
    { code: "2.1.1", name: "Proveedores", type: "liability" }
  ];

  for (const acc of accounts) {
    await db
      .collection("companies")
      .doc(companyId)
      .collection("accounts")
      .add({
        ...acc,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });
  }

  // Libro diario (ejemplo)
  await db
    .collection("companies")
    .doc(companyId)
    .collection("journalEntries")
    .add({
      date: "2026-01-13",
      description: "Asiento de apertura",
      lines: [
        { account: "Caja", debit: 500, credit: 0 },
        { account: "Capital", debit: 0, credit: 500 }
      ],
      createdBy: userId,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

  // Reporte
  await db
    .collection("companies")
    .doc(companyId)
    .collection("reports")
    .add({
      type: "balance_general",
      period: "2026-01",
      status: "generated",
      fileUrl: "https://storage.googleapis.com/demo.pdf",
      generatedBy: userId,
      generatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

  console.log("Firestore seed completo. Todo OK.");
}

seed();
