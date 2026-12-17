'use client';

import React from 'react';
import Link from 'next/link';
import DiamondProductForm from '@/app/components/DiamondProductForm';
import { useAuthStore } from '@/store/authStore';
import { ShieldAlert } from 'lucide-react';

export default function NewDiamondProductPage() {
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  if (!canEdit) {
    return (
      <div className="p-8 max-w-md mx-auto text-center space-y-4 my-12 bg-white rounded-2xl border border-gray-200 shadow-sm">
        <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto" />
        <h2 className="text-lg font-bold text-gray-900">Access Restricted</h2>
        <p className="text-xs text-gray-500">
          Your account has View Only permissions. You do not have permission to add diamond products.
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

  return (
    <div className="p-3 sm:p-5 w-full mx-auto">
      <DiamondProductForm key="new-diamond-product" />
    </div>
  );
}
