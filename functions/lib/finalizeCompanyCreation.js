"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.finalizeCompanyCreation = void 0;
const admin = require("firebase-admin");
const functions = require("firebase-functions");
const db = admin.firestore();
exports.finalizeCompanyCreation = functions.https.onCall(async (_, context) => {
    var _a, _b;
    if (!context.auth) {
        throw new functions.https.HttpsError("unauthenticated", "No auth");
    }
    const uid = context.auth.uid;
    const userRef = db.collection("users").doc(uid);
    const userSnap = await userRef.get();
    const wizard = (_a = userSnap.data()) === null || _a === void 0 ? void 0 : _a.wizard;
    if (!((_b = wizard === null || wizard === void 0 ? void 0 : wizard.data) === null || _b === void 0 ? void 0 : _b.companyName)) {
        throw new functions.https.HttpsError("failed-precondition", "Wizard incompleto");
    }
    const companyRef = db.collection("companies").doc();
    const batch = db.batch();
    batch.set(companyRef, {
        name: wizard.data.companyName,
        country: wizard.data.country,
        currency: wizard.data.currency,
        plan: wizard.data.plan || "trial",
        ownerId: uid,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        status: "active",
    });
    batch.set(companyRef.collection("users").doc(uid), {
        role: "owner",
        joinedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    batch.update(userRef, {
        companyId: companyRef.id,
        role: "owner",
        wizard: admin.firestore.FieldValue.delete(),
    });
    await batch.commit();
    return {
        success: true,
        companyId: companyRef.id,
    };
});
//# sourceMappingURL=finalizeCompanyCreation.js.map