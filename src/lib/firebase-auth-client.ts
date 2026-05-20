'use client';

import {
  User,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
} from 'firebase/auth';
import { auth } from '@/firebase/init';

export function sendResetPasswordEmail(email: string) {
  return sendPasswordResetEmail(auth, email);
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
