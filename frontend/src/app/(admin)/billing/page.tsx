import { Suspense } from 'react';
import BillingManagement from '@/app/components/BillingManagement';

export const metadata = {
  title: 'Billing Management | Stock App',
  description: 'Manage sales bills, lookup products by tag, and deduct stock inventory.',
};

export default function BillingPage() {
  return (
    <Suspense fallback={null}>
      <BillingManagement />
    </Suspense>
  );
}
