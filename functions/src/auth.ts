import * as functions from "firebase-functions";
import * as admin from "firebase-admin";

const db = admin.firestore();

/**
 * Triggered when a new Firebase user is created.
 * Creates a corresponding user profile document in Firestore.
 */
export const onUserCreate = functions.auth.user().onCreate(async (user) => {
  const { uid, email, displayName } = user;

  const userRef = db.collection("users").doc(uid);

  return userRef.set({
    id: uid,
    email: email,
    name: displayName,
    companyIds: [],
    activeCompanyId: null,
    role: null,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    status: "active",
  });
});