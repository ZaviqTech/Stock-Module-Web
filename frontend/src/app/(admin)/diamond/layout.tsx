'use client';
import React from 'react';

export default function DiamondLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full flex flex-col h-full bg-white">
      <div className="flex-grow overflow-y-auto w-full">
        {children}
      </div>
    </div>
  );
}
