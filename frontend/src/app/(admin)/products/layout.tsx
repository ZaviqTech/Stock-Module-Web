'use client';
import React from 'react';

export default function ProductsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full flex flex-col h-full bg-white">
      <div className="flex-grow overflow-y-auto">
        {children}
      </div>
    </div>
  );
}
