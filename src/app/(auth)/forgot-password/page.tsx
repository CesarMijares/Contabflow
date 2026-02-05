// src/app/(auth)/forgot-password/page.tsx
import { ForgotPasswordForm } from '@/components/auth/forgot-password';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Recuperar Contraseña | ContabFlow',
  description: 'Recupera tu contraseña de ContabFlow para volver a automatizar tu contabilidad.',
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
