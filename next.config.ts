import type { NextConfig } from 'next';

import { BRAND } from './shared/brand';

const frontendIndex = BRAND.embeddedPath + 'index.html';

const config: NextConfig = {
  turbopack: { root: process.cwd() },
  serverExternalPackages: ['pdfjs-dist'],
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', destination: frontendIndex },
        { source: '/discover', destination: frontendIndex },
        { source: '/map', destination: frontendIndex },
        { source: '/search', destination: frontendIndex },
        { source: '/building/:buildingId((?!demo-[123]$)[^/]+)', destination: frontendIndex },
        { source: '/compare', destination: frontendIndex },
        { source: '/saved', destination: frontendIndex },
        { source: '/account', destination: frontendIndex },
        { source: '/login', destination: frontendIndex },
        { source: '/signup', destination: frontendIndex },
        { source: '/auth/callback', has: [{ type: 'query', key: 'flow', value: 'browser' }], destination: frontendIndex },
        { source: '/how-it-works', destination: frontendIndex },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "") + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https:; worker-src 'self' blob:; font-src 'self' data:; frame-src https://www.google.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
      ],
    }];
  },
};

export default config;
