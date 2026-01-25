"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.reverseJournalEntry = exports.postJournalEntry = exports.onUserCreate = exports.createCompany = void 0;
const admin = __importStar(require("firebase-admin"));
const functions = __importStar(require("firebase-functions"));
admin.initializeApp();
const db = admin.firestore();
exports.createCompany = functions.https.onCall(async (_, context) => {
    var _a;
    console.log("🚀 === INICIO createCompany ===");
    try {
        // 1. VERIFICACIÓN DE SEGURIDAD
        console.log("1️⃣ Verificando autenticación...");
        if (!context.auth) {
            console.error("❌ Usuario no autenticado");
            throw new functions.https.HttpsError("unauthenticated", "El usuario no está autenticado.");
        }
        const uid = context.auth.uid;
        console.log("✅ Usuario autenticado:", uid);
        // 2. LEER PERFIL DEL USUARIO
        console.log("2️⃣ Leyendo perfil del usuario...");
        const userRef = db.collection("users").doc(uid);
        const userSnap = await userRef.get();
        if (!userSnap.exists) {
            console.error("❌ Perfil no encontrado para UID:", uid);
            throw new functions.https.HttpsError("not-found", "Perfil de usuario no encontrado.");
        }
        const userData = userSnap.data();
        console.log("✅ Perfil encontrado:", {
            email: userData === null || userData === void 0 ? void 0 : userData.email,
            name: userData === null || userData === void 0 ? void 0 : userData.name,
            hasWizard: !!(userData === null || userData === void 0 ? void 0 : userData.wizard),
        });
        // 3. VALIDAR DATOS DEL WIZARD
        console.log("3️⃣ Validando datos del wizard...");
        const wizard = userData === null || userData === void 0 ? void 0 : userData.wizard;
        if (!((_a = wizard === null || wizard === void 0 ? void 0 : wizard.data) === null || _a === void 0 ? void 0 : _a.companyName)) {
            console.error("❌ Falta companyName en wizard");
            throw new functions.https.HttpsError("failed-precondition", "Falta el nombre de la empresa en el wizard.");
        }
        console.log("✅ Datos del wizard:", wizard.data);
        // 4. CARGAR PLAN DE CUENTAS
        console.log("4️⃣ Cargando plan de cuentas...");
        let defaultChartOfAccounts = [];
        try {
            defaultChartOfAccounts = require("./default-chart-of-accounts.json");
            console.log("✅ Cuentas cargadas:", defaultChartOfAccounts.length);
        }
        catch (jsonError) {
            console.error("❌ Error cargando JSON:", jsonError);
            throw new functions.https.HttpsError("internal", `Error cargando plan de cuentas: ${jsonError.message}`);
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
    }
    catch (error) {
        console.error("💥 ERROR:", error);
        if (error instanceof functions.https.HttpsError) {
            throw error;
        }
        throw new functions.https.HttpsError("internal", `Error: ${error.message}`);
    }
});
var auth_1 = require("./auth");
Object.defineProperty(exports, "onUserCreate", { enumerable: true, get: function () { return auth_1.onUserCreate; } });
var accounting_1 = require("./accounting");
Object.defineProperty(exports, "postJournalEntry", { enumerable: true, get: function () { return accounting_1.postJournalEntry; } });
Object.defineProperty(exports, "reverseJournalEntry", { enumerable: true, get: function () { return accounting_1.reverseJournalEntry; } });
//# sourceMappingURL=index.js.map