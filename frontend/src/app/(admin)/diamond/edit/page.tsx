'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import DiamondProductForm from '@/app/components/DiamondProductForm';
import { useAuthStore } from '@/store/authStore';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';

function EditDiamondContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  if (!canEdit) {
    return (
      <div className="p-8 max-w-md mx-auto text-center space-y-4 my-12 bg-white rounded-2xl border border-gray-200 shadow-sm">
        <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto" />
        <h2 className="text-lg font-bold text-gray-900">Access Restricted</h2>
        <p className="text-xs text-gray-500">
          Your account has View Only permissions. You cannot edit diamond products.
        </p>
        <Link
          href="/diamond"
          className="inline-block px-4 py-2 bg-gray-900 text-white text-xs font-semibold rounded-lg hover:bg-black transition-colors"
        >
          Return to Diamond List
        </Link>
      </div>
    );
  }

  if (!id) {
    return (
      <div className="p-8 text-center text-slate-500 font-mono text-xs">
        No product ID provided for editing.
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-5 w-full mx-auto">
      <DiamondProductForm key={`edit-diamond-${id}`} productId={id} />
    </div>
  );
}

export default function EditDiamondPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500 font-mono text-xs">Loading editor...</div>}>
      <EditDiamondContent />
    </Suspense>
  );
}
