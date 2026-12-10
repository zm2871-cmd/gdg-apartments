import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { BRAND } from '../shared/brand'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['NYC_INSIGHT_', 'HEARTHSTONE_'])
  const target = env.NYC_INSIGHT_DEV_API_TARGET ?? env.HEARTHSTONE_DEV_API_TARGET
  const embedded = (process.env.NYC_INSIGHT_EMBEDDED_BUILD ?? process.env.HEARTHSTONE_EMBEDDED_BUILD) === '1'
  return {
    plugins: [react(), {
      name: 'product-metadata',
      transformIndexHtml: html => html.replaceAll('%BRAND_NAME%', BRAND.name)
        .replaceAll('%BRAND_TAGLINE%', BRAND.tagline).replaceAll('%BRAND_DESCRIPTION%', BRAND.description),
    }],
    define: {
      'import.meta.env.VITE_EMBEDDED_COOKIE_AUTH': JSON.stringify(embedded ? '1' : '0'),
    },
    base: embedded ? BRAND.embeddedPath : '/',
    build: embedded ? { outDir: '../public' + BRAND.embeddedPath, emptyOutDir: true } : undefined,
    server: target ? {
      proxy: {
        '/api': { target, changeOrigin: false },
        '^/auth/callback(?!.*[?&]flow=browser(?:&|$))': { target, changeOrigin: false },
      },
    } : undefined,
  }
})
