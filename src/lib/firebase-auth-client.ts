'use client';

import {
  User,
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { auth } from '@/firebase/init';

export function sendResetPasswordEmail(email: string) {
  return sendPasswordResetEmail(auth, email);
}

export function verifyFirebaseActionCode(code: string) {
  return checkActionCode(auth, code);
}

export function applyFirebaseActionCode(code: string) {
  return applyActionCode(auth, code);
}

export function verifyResetPasswordCode(code: string) {
  return verifyPasswordResetCode(auth, code);
}

export function confirmResetPassword(code: string, newPassword: string) {
  return confirmPasswordReset(auth, code, newPassword);
}

export async function reauthenticateWithPassword(user: User, password: string) {
  if (!user.email) {
    throw new Error('No se pudo validar la sesion actual.');
  }

  const credential = EmailAuthProvider.credential(user.email, password);
  await reauthenticateWithCredential(user, credential);
}

export async function updateCurrentUserPassword(user: User, currentPassword: string, newPassword: string) {
  await reauthenticateWithPassword(user, currentPassword);
  await updatePassword(user, newPassword);
}
