import { Suspense } from 'react';
import { DatafastResult } from '@/components/billing/datafast-result';

export default function DatafastResultPage() {
  return (
    <Suspense fallback={null}>
      <DatafastResult />
    </Suspense>
  );
}
