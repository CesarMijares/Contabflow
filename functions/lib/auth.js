"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.onUserCreate = void 0;
const functions = require("firebase-functions");
const admin = require("firebase-admin");
const db = admin.firestore();
/**
 * Triggered when a new Firebase user is created.
 * Creates a corresponding user profile document in Firestore.
 */
exports.onUserCreate = functions.auth.user().onCreate(async (user) => {
    const { uid, email, displayName } = user;
    const userRef = db.collection("users").doc(uid);
    return userRef.set({
        id: uid,
        email: email,
        name: displayName,
        companyId: null,
        role: null,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
});
//# sourceMappingURL=auth.js.map