import React from 'react';

export interface CircularLoaderProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  color?: 'primary' | 'gold' | 'white' | 'muted';
  className?: string;
}

export function CircularLoader({
  size = 'md',
  color = 'gold',
  className = '',
}: CircularLoaderProps) {
  const sizeMap = {
    xs: 'w-3.5 h-3.5',
    sm: 'w-5 h-5',
    md: 'w-8 h-8',
    lg: 'w-12 h-12',
    xl: 'w-16 h-16',
  };

  const strokeMap = {
    xs: 3.5,
    sm: 3,
    md: 2.75,
    lg: 2.5,
    xl: 2.25,
  };

  const colorMap = {
    gold: {
      track: 'text-amber-500/15',
      indicator: 'text-amber-600 dark:text-amber-400',
    },
    primary: {
      track: 'text-gray-900/10 dark:text-white/10',
      indicator: 'text-gray-900 dark:text-white',
    },
    white: {
      track: 'text-white/25',
      indicator: 'text-white',
    },
    muted: {
      track: 'text-gray-400/20',
      indicator: 'text-gray-500 dark:text-gray-400',
    },
  };

  const stroke = strokeMap[size];
  const { track, indicator } = colorMap[color];

  return (
    <svg
      className={`animate-spin ${sizeMap[size]} ${className}`}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="status"
      aria-label="Loading"
    >
      {/* Background Track Circle */}
      <circle
        cx="20"
        cy="20"
        r="16"
        stroke="currentColor"
        strokeWidth={stroke}
        className={track}
      />
      {/* Active Spinning Arc */}
      <path
        d="M36 20c0-8.837-7.163-16-16-16"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        className={indicator}
      />
    </svg>
  );
}

export interface LoadingScreenProps {
  message?: string;
  subMessage?: string;
  fullScreen?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  color?: 'primary' | 'gold' | 'white' | 'muted';
  className?: string;
}

export default function LoadingScreen({
  message = 'Loading...',
  subMessage,
  fullScreen = true,
  size = 'lg',
  color = 'gold',
  className = '',
}: LoadingScreenProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center select-none ${
        fullScreen
          ? 'fixed inset-0 z-50 bg-white/85 dark:bg-gray-950/85 backdrop-blur-xs p-6'
          : 'w-full py-12 px-4 bg-transparent'
      } ${className}`}
    >
      <div className="flex flex-col items-center justify-center text-center space-y-3 max-w-xs">
        <CircularLoader size={size} color={color} />
        {message && (
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-700 dark:text-gray-200 animate-pulse">
            {message}
          </p>
        )}
        {subMessage && (
          <p className="text-[11px] text-gray-400 dark:text-gray-500">
            {subMessage}
          </p>
        )}
      </div>
    </div>
  );
}
