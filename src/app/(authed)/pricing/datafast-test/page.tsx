import { Suspense } from 'react';
import { DatafastTestCheckout } from '@/components/billing/datafast-test-checkout';

export default function DatafastTestPage() {
  return (
    <Suspense fallback={null}>
      <DatafastTestCheckout />
    </Suspense>
  );
}
