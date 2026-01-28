
import * as admin from "firebase-admin";
import * as functions from "firebase-functions";

admin.initializeApp();
const db = admin.firestore();

export const createCompany = functions.https.onCall(
  async (_, context) => {
    console.log("🚀 === INICIO createCompany ===");
    
    try {
      // 1. VERIFICACIÓN DE SEGURIDAD
      console.log("1️⃣ Verificando autenticación...");
      if (!context.auth) {
        console.error("❌ Usuario no autenticado");
        throw new functions.https.HttpsError(
          "unauthenticated", 
          "El usuario no está autenticado."
        );
      }

      const uid = context.auth.uid;
      console.log("✅ Usuario autenticado:", uid);

      // 2. LEER PERFIL DEL USUARIO
      console.log("2️⃣ Leyendo perfil del usuario...");
      const userRef = db.collection("users").doc(uid);
      const userSnap = await userRef.get();

      if (!userSnap.exists) {
        console.error("❌ Perfil no encontrado para UID:", uid);
        throw new functions.https.HttpsError(
          "not-found",
          "Perfil de usuario no encontrado."
        );
      }

      const userData = userSnap.data();
      console.log("✅ Perfil encontrado:", {
        email: userData?.email,
        name: userData?.name,
        hasWizard: !!userData?.wizard,
      });

      // 3. VALIDAR DATOS DEL WIZARD
      console.log("3️⃣ Validando datos del wizard...");
      const wizard = userData?.wizard;
      
      if (!wizard?.data?.companyName) {
        console.error("❌ Falta companyName en wizard");
        throw new functions.https.HttpsError(
          "failed-precondition",
          "Falta el nombre de la empresa en el wizard."
        );
      }

      console.log("✅ Datos del wizard:", wizard.data);

      // 4. CARGAR PLAN DE CUENTAS
      console.log("4️⃣ Cargando plan de cuentas...");
      let defaultChartOfAccounts: any[] = [];
      
      try {
        defaultChartOfAccounts = require("./data/default-chart-of-accounts.json");
        console.log("✅ Cuentas cargadas:", defaultChartOfAccounts.length);
      } catch (jsonError: any) {
        console.error("❌ Error cargando JSON:", jsonError);
        throw new functions.https.HttpsError(
          "internal",
          `Error cargando plan de cuentas: ${jsonError.message}`
        );
      }

      // 5. CREAR EMPRESA
      console.log("5️⃣ Creando empresa...");
      const companyRef = db.collection("companies").doc();
      const companyId = companyRef.id;

      await companyRef.set({
        id: companyId,
        name: wizard.data.companyName,
        country: wizard.data.country || "EC",
        currency: wizard.data.currency || "USD",
        plan: wizard.data.plan || "trial",
        ruc: wizard.data.ruc || "",
        ownerId: uid,
        status: "active",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      console.log("✅ Empresa creada:", companyId);

      // 6. CREAR MEMBRESÍA
      console.log("6️⃣ Creando membresía...");
      await companyRef.collection("users").doc(uid).set({
        role: "owner",
        joinedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      console.log("✅ Membresía creada");

      // 7. CREAR PLAN DE CUENTAS
      console.log("7️⃣ Creando plan de cuentas...");
      for (const account of defaultChartOfAccounts) {
        await companyRef.collection('chart_of_accounts').doc(account.code).set({
          code: account.code,
          name: account.name,
          type: account.type,
          balance: account.balance || 0,
          currency: wizard.data.currency || "USD",
          isActive: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      console.log("✅ Plan de cuentas creado:", defaultChartOfAccounts.length);

      // 8. ACTUALIZAR USUARIO
      console.log("8️⃣ Actualizando usuario...");
      await userRef.update({
        companyIds: admin.firestore.FieldValue.arrayUnion(companyId),
        activeCompanyId: companyId,
        role: "owner",
        wizard: admin.firestore.FieldValue.delete(),
      });
      console.log("✅ Usuario actualizado");

      console.log("🎉 === ÉXITO TOTAL ===");
      return { success: true, companyId };

    } catch (error: any) {
      console.error("💥 ERROR:", error);
      if (error instanceof functions.https.HttpsError) {
        throw error;
      }
      throw new functions.https.HttpsError(
        "internal",
        `Error: ${error.message}`
      );
    }
  }
);


export { onUserCreate } from "./auth";
export { postJournalEntry, reverseJournalEntry } from "./accounting";
