
import * as admin from "firebase-admin";
import * as functions from "firebase-functions";
import { defaultChartOfAccounts } from "./data/default-chart-of-accounts";

admin.initializeApp();
const db = admin.firestore();

export const createCompany = functions
  .region('us-central1')
  .https.onCall(async (data, context) => {
    console.log("🚀 === INICIO createCompany ===");
    console.log("📦 Data recibida del cliente:", data);
    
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

      // 2. OBTENER DATOS DE LA EMPRESA DEL PARÁMETRO O DEL PERFIL
      console.log("2️⃣ Obteniendo datos de la empresa...");
      
      let companyData = data;
      
      // Si no vienen datos en el parámetro, intentar leer del perfil
      if (!companyData || !companyData.companyName) {
        console.log("⚠️ No hay datos en el parámetro, leyendo del perfil...");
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
        const wizard = userData?.wizard;
        
        if (!wizard?.data?.companyName) {
          console.error("❌ Falta companyName en wizard del perfil");
          throw new functions.https.HttpsError(
            "failed-precondition",
            "Falta el nombre de la empresa en el wizard."
          );
        }
        
        companyData = wizard.data;
      }
      
      console.log("✅ Datos de la empresa:", companyData);

      // 3. VALIDAR DATOS OBLIGATORIOS
      console.log("3️⃣ Validando datos obligatorios...");
      if (!companyData.companyName) {
        console.error("❌ Falta companyName");
        throw new functions.https.HttpsError(
          "invalid-argument",
          "El nombre de la empresa es obligatorio."
        );
      }

      // 4. PLAN DE CUENTAS (ya importado al inicio)
      console.log("4️⃣ Usando plan de cuentas importado...");
      console.log("✅ Cuentas disponibles:", defaultChartOfAccounts.length);

      // 5. CREAR EMPRESA
      console.log("5️⃣ Creando empresa...");
      const companyRef = db.collection("companies").doc();
      const companyId = companyRef.id;

      await companyRef.set({
        id: companyId,
        name: companyData.companyName,
        country: companyData.country || "EC",
        currency: companyData.currency || "USD",
        plan: companyData.plan || "trial",
        ruc: companyData.ruc || "",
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
          balance: 0,
          currency: companyData.currency || "USD",
          isActive: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      console.log("✅ Plan de cuentas creado:", defaultChartOfAccounts.length);

      // 8. ACTUALIZAR USUARIO
      console.log("8️⃣ Actualizando usuario...");
      const userRef = db.collection("users").doc(uid);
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
  });


export { onUserCreate } from "./auth";
export { postJournalEntry, reverseJournalEntry } from "./accounting";
export { expirePlansDaily, planExpirationRemindersDaily } from "./billing";
