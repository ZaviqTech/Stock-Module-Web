'use client';

import React, { Suspense } from 'react';
import DiamondProducts from '@/app/components/DiamondProducts';

export default function DiamondPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500 font-mono text-xs">Loading Diamond inventory...</div>}>
      <DiamondProducts />
    </Suspense>
  );
}
