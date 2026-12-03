'use client';

import { Suspense } from 'react';
import SignupForm from '@/components/auth/signup-form';

export default function SignupPage() {
  // useSearchParams (motivo=no-registrado) necesita Suspense en Next 15.
  return (
    <Suspense fallback={null}>
      <SignupForm />
    </Suspense>
  );
}
