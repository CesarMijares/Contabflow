'use client';

import SignupForm from '../../../components/auth/signup-form';

export default function SignupPage() {
  // The signup form now handles redirection after a successful signup.
  // This ensures the signup page is always accessible.
  return <SignupForm />;
}
