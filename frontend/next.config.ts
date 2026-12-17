import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === 'development';
const isExport = !isDev || process.env.EXPORT_STATIC === 'true';

const nextConfig: NextConfig = {
  output: isExport ? 'export' : undefined,
  experimental: {
    cpus: 1,
  },
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
  // @ts-ignore
  allowedDevOrigins: ['192.168.1.4', '*.bullionkart.in', '*.trycloudflare.com', '*.ngrok-free.app', '*.ngrok-free.dev', '*'],
  ...(isExport ? {} : {
    async rewrites() {
      return [
        {
          source: '/api/:path*/',
          destination: 'http://127.0.0.1:1947/api/:path*/',
        },
        {
          source: '/api/:path*',
          destination: 'http://127.0.0.1:1947/api/:path*',
        },
        {
          source: '/media/:path*/',
          destination: 'http://127.0.0.1:1947/media/:path*/',
        },
        {
          source: '/media/:path*',
          destination: 'http://127.0.0.1:1947/media/:path*',
        },
      ];
    },
  }),
};

export default nextConfig;
