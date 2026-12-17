'use client';

import React from 'react';
import Link from 'next/link';
import ProductForm from '@/app/components/ProductForm';
import { useAuthStore } from '@/store/authStore';
import { ShieldAlert } from 'lucide-react';

export default function NewProductPage() {
  const adminUser = useAuthStore((state) => state.adminUser);
  const canEdit = adminUser?.role === 'owner' || adminUser?.permission === 'view_edit';

  if (!canEdit) {
    return (
      <div className="p-8 max-w-md mx-auto text-center space-y-4 my-12 bg-white rounded-2xl border border-gray-200 shadow-sm">
        <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto" />
        <h2 className="text-lg font-bold text-gray-900">Access Restricted</h2>
        <p className="text-xs text-gray-500">
          Your account has View Only permissions. You do not have permission to add or modify products.
        </p>
        <Link
          href="/products"
          className="inline-block px-4 py-2 bg-gray-900 text-white text-xs font-semibold rounded-lg hover:bg-black transition-colors"
        >
          Return to Product List
        </Link>
      </div>
    );
  }

  return (
    <div className="px-4 sm:px-5 pt-2 pb-5 w-full mx-auto">
      <ProductForm key="new-page-product" />
    </div>
  );
}
