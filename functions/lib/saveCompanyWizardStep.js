"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveCompanyWizardStep = void 0;
const admin = require("firebase-admin");
const functions = require("firebase-functions");
const db = admin.firestore();
exports.saveCompanyWizardStep = functions.https.onCall(async (data, context) => {
    if (!context.auth) {
        throw new functions.https.HttpsError("unauthenticated", "No auth");
    }
    const uid = context.auth.uid;
    const { step, payload } = data;
    if (!step || !payload) {
        throw new functions.https.HttpsError("invalid-argument", "Step o payload inválido");
    }
    const userRef = db.collection("users").doc(uid);
    await userRef.set({
        wizard: {
            step,
            data: payload,
        },
    }, { merge: true });
    return { success: true };
});
//# sourceMappingURL=saveCompanyWizardStep.js.map