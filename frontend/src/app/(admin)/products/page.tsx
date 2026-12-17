'use client';
import React, { Suspense } from 'react';
import AdminProducts from '@/app/components/AdminProducts';

export default function ProductsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500 font-mono text-xs">Loading products...</div>}>
      <AdminProducts defaultTab="products" />
    </Suspense>
  );
}
