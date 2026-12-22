// src/app/(auth)/forgot-password/page.tsx
import { ForgotPasswordForm } from '@/components/auth/forgot-password';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Recupera tu contraseña | ContabFlow',
  description: 'Recupera tu contraseña de ContabFlow.',
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
