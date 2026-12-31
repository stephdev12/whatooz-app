import type { NextConfig } from 'next'
import path from 'path'

const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=()' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
  turbopack: {
    root: path.resolve(__dirname),
  },
  // Vercel deployment: standalone output for optimal cold starts
  output: 'standalone',

  // Strict React mode for catching issues early
  reactStrictMode: true,

  // WhatsApp media images from Meta CDN
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.fbcdn.net',
      },
      {
        protocol: 'https',
        hostname: '*.whatsapp.net',
      },
    ],
  },
}

export default nextConfig
