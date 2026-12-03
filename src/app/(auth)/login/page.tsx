'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { LoginForm } from '@/components/auth/login-form';
import { LoginPreview } from '@/components/auth/login-preview';

export default function LoginPage() {
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-6">
      <p className="text-right text-sm text-[#C5D2E8]">
        ¿Nuevo en ContabFlow?{' '}
        <Link href="/signup" className="font-semibold text-[#C5D2E8] underline hover:text-white">
          Crea tu cuenta
        </Link>
      </p>
      <div className="flex flex-wrap items-stretch gap-8">
        {/* useSearchParams (?next=) necesita Suspense en Next 15 */}
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
        <LoginPreview />
      </div>
    </div>
  );
}
