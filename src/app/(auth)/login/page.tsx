'use client';

import { LoginForm } from '@/components/auth/login-form';

export default function LoginPage() {
  // The login form now handles redirection after a successful login attempt.
  // This ensures the login page is always accessible, allowing users to
  // sign in with different accounts if needed.
  return <LoginForm />;
}